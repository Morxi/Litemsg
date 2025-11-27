import { logger } from '@/lib/logger';
import { NatsClient, type Message, type SavedMessage, type ChannelEvent, type Channel } from '@/lib/natsClient';
import PocketBase from 'pocketbase';
import { useCallback, useEffect, useRef, useState } from 'react';

// Re-export types for components that import from the hook
export type { Message, SavedMessage, ChannelEvent, Channel } from '@/lib/natsClient';

interface UseNatsClientOptions {
    onChannelEvent?: (event: ChannelEvent) => void;
    onNewMessage?: (channelId: string, message: Message) => void;
    onChannelRefreshNeeded?: () => void; // Callback to trigger channel refresh
    onChannelShouldSubscribe?: (channelId: string) => void; // Callback to trigger channel subscription
    pocketbase?: PocketBase; // PocketBase instance for authentication
    enableNkeysAuth?: boolean; // Enable NKeys authentication (default: true)
}

export const useNatsClient = (options: UseNatsClientOptions = {}) => {
    const {
        onChannelEvent,
        onNewMessage,
        onChannelRefreshNeeded,
        onChannelShouldSubscribe,
        pocketbase,
        enableNkeysAuth = true
    } = options;

    const [connected, setConnected] = useState(false);
    const [channels, setChannels] = useState<Channel[]>([]);
    const [messages, setMessages] = useState<Map<string, Message[]>>(new Map());
    const natsClientRef = useRef<NatsClient | null>(null);

    // 使用 ref 存储回调的最新引用，避免闭包陷阱
    const onChannelEventRef = useRef(onChannelEvent);
    const onNewMessageRef = useRef(onNewMessage);
    const onChannelRefreshNeededRef = useRef(onChannelRefreshNeeded);
    const onChannelShouldSubscribeRef = useRef(onChannelShouldSubscribe);
    const connectedRef = useRef(connected);

    // 更新回调引用
    useEffect(() => {
        onChannelEventRef.current = onChannelEvent;
        onNewMessageRef.current = onNewMessage;
        onChannelRefreshNeededRef.current = onChannelRefreshNeeded;
        onChannelShouldSubscribeRef.current = onChannelShouldSubscribe;
    }, [onChannelEvent, onNewMessage, onChannelRefreshNeeded, onChannelShouldSubscribe]);

    // 更新连接状态引用
    useEffect(() => {
        connectedRef.current = connected;
    }, [connected]);

    useEffect(() => {
        if (!pocketbase) {
            logger.warn('[useNatsClient] No PocketBase instance provided');
            return;
        }

        // Initialize NATS client
        const natsClient = new NatsClient(pocketbase, enableNkeysAuth);
        natsClientRef.current = natsClient;

        const startConnection = async () => {
            try {
                await natsClient.connect();
                setConnected(true);
                logger.log('[useNatsClient] Connected to NATS WebSocket');
            } catch (error) {
                logger.error('[useNatsClient] Failed to connect to NATS:', error);
                setConnected(false);
            }
        };

        startConnection();

        return () => {
            natsClient.disconnect();
        };
    }, [pocketbase, enableNkeysAuth]);

    // Setup system event handling
    useEffect(() => {
        if (!natsClientRef.current || !connected) return;

        // This is handled internally by the NatsClient
        // The hook will handle channel events through the onChannelEvent callback
    }, [connected, onChannelEvent]);

  
    // Channel management function - allows external components to set channels
    const setChannelList = useCallback((channelList: Channel[]) => {
        setChannels(channelList);
    }, []);

    const fetchChannelHistory = useCallback(async (channelId: string, limit = 50) => {
        if (!natsClientRef.current) return;

        try {
            const history = await natsClientRef.current.fetchChannelHistory(channelId, channels, limit);
            logger.log(`[useNatsClient] Fetched ${history.length} messages for ${channelId}`);

            setMessages((prev) => {
                const existing = prev.get(channelId) || [];
                const historyIds = new Set(history.map((msg) => msg.id));
                const merged = [...history];
                for (const msg of existing) {
                    if (!historyIds.has(msg.id)) {
                        merged.push(msg);
                    }
                }

                // Sort by timestamp to ensure correct order
                merged.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

                const newMap = new Map(prev);
                newMap.set(channelId, merged);
                return newMap;
            });
        } catch (err) {
            logger.error(`[useNatsClient] Failed to fetch history for ${channelId}:`, err);
        }
    }, [channels]);

    const appendMessage = useCallback((channelId: string, incoming: Message) => {
        logger.log(`[useNatsClient] Received message for ${channelId}:`, incoming);
        setMessages((prev) => {
            const channelMessages = prev.get(channelId) || [];
            if (channelMessages.some((msg) => msg.id === incoming.id)) {
                return prev;
            }
            const newMessages = [...channelMessages, incoming];
            // Ensure sorted (though usually appending is enough if time flows forward)
            newMessages.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

            const newMap = new Map(prev);
            newMap.set(channelId, newMessages);
            return newMap;
        });
    }, []);

    // Periodically clean up messages from left channels
    useEffect(() => {
        const interval = setInterval(() => {
            setChannels(prev => {
                const leftChannelIds = prev.filter(ch => ch.isLeft).map(ch => ch.id);
                if (leftChannelIds.length > 0) {
                    logger.log(`[NATS] Cleaning up messages for left channels: ${leftChannelIds.join(', ')}`);
                    setMessages(messagesPrev => {
                        const newMap = new Map(messagesPrev);
                        leftChannelIds.forEach(id => newMap.delete(id));
                        return newMap;
                    });
                }
                return prev;
            });
        }, 30000); // Clean up every 30 seconds

        return () => clearInterval(interval);
    }, []);

    const subscribeToChannel = useCallback(async (channelId: string) => {
        if (!natsClientRef.current || !connected) {
            logger.error('[useNatsClient] Not connected to NATS');
            return;
        }

        // Check if this is a left DM channel that user no longer has access to
        const leftChannel = channels.find(ch => ch.id === channelId && ch.isLeft);
        if (leftChannel) {
            logger.log(`[useNatsClient] Refusing to subscribe to left DM channel ${channelId}`);
            return;
        }

        try {
            await natsClientRef.current.subscribeToChannel(channelId, (chId, message) => {
                // Check if this is a message in a left private_message channel - if so, reactivate it
                setChannels(prev => {
                    const channel = prev.find(ch => ch.id === chId);
                    if (channel && (channel.type === 'private_message' || channel.type === 'dm') && channel.isLeft) {
                        logger.log(`[useNatsClient] Reactivating left private_message channel: ${channel.name}`);
                        const updatedChannels = prev.map(ch => {
                            if (ch.id === chId) {
                                return { ...ch, isLeft: false };
                            }
                            return ch;
                        });

                        // Trigger channel refresh to get updated channel info
                        if (onChannelRefreshNeededRef.current) {
                            logger.log(`[useNatsClient] Triggering channel refresh for reactivated DM`);
                            onChannelRefreshNeededRef.current();
                        }

                        return updatedChannels;
                    }
                    return prev;
                });

                // Use the latest callback reference
                if (onNewMessageRef.current) {
                    onNewMessageRef.current(chId, message);
                }

                appendMessage(chId, message);
            });

            logger.log(`[useNatsClient] Subscribed to channel: ${channelId}`);

            // THEN fetch history
            await fetchChannelHistory(channelId);
        } catch (err) {
            logger.error(`[useNatsClient] Failed to subscribe to channel ${channelId}:`, err);
        }
    }, [appendMessage, connected, fetchChannelHistory]);

    const unsubscribeFromChannel = (channelId: string) => {
        if (natsClientRef.current) {
            natsClientRef.current.unsubscribeFromChannel(channelId);
            logger.log(`[useNatsClient] Unsubscribed from channel: ${channelId}`);
        }
    };

    const publishMessage = async (channel: string, nickname: string, content: string) => {
        if (!natsClientRef.current) {
            throw new Error('NATS client not initialized');
        }

        await natsClientRef.current.publishMessage(channel, nickname, content);
    };

    // Saved Messages functionality
    const subscribeToSavedMessages = useCallback((
        onSavedMessage: (message: SavedMessage) => void,
        onSavedMessageDeleted: (messageId: string) => void
    ) => {
        if (!natsClientRef.current) {
            logger.warn('[useNatsClient] NATS client not available for saved messages');
            throw new Error('NATS client not available for saved messages');
        }

        return natsClientRef.current.subscribeToSavedMessages(onSavedMessage, onSavedMessageDeleted);
    }, []);

    const unsubscribeFromSavedMessages = useCallback(() => {
        if (natsClientRef.current) {
            natsClientRef.current.unsubscribeFromSavedMessages();
        }
    }, []);

    const saveMessageToChannel = useCallback(async (
        content: string,
        contentType: string = 'text',
        title?: string,
        category?: string,
        tags?: string,
        folder?: string,
        sourceInfo?: Record<string, unknown>
    ) => {
        if (!natsClientRef.current) {
            throw new Error('NATS client not available');
        }

        return await natsClientRef.current.saveMessageToChannel(
            content,
            contentType,
            title,
            category,
            tags,
            folder,
            sourceInfo
        );
    }, []);

    const getSavedMessage = useCallback((_messageId: string): SavedMessage | undefined => {
        // This would typically fetch from local state or API
        // For now, this is handled by the SavedMessageManager
        return undefined;
    }, []);

    return {
        connected,
        channels,
        messages,
        subscribeToChannel,
        unsubscribeFromChannel,
        publishMessage,
        setChannelList, // Allow external components to set channels
        subscribeToSavedMessages,
        unsubscribeFromSavedMessages,
        saveMessageToChannel,
        getSavedMessage,
    };
};
