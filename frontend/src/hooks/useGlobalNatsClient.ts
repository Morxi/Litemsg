import { logger } from '@/lib/logger';
import type {
    Channel,
    ChannelEvent,
    Message,
    SavedMessage
} from '@/lib/natsClient';
import NatsClientManager from '@/lib/natsClientManager';
import { pb } from '@/lib/pocketbase';
import PocketBase from 'pocketbase';
import { useCallback, useEffect, useRef, useState } from 'react';

// Re-export types for convenience
export type { Channel, ChannelEvent, Message, SavedMessage } from '@/lib/natsClient';

interface UseGlobalNatsClientOptions {
    onChannelEvent?: (event: ChannelEvent) => void;
    onNewMessage?: (channelId: string, message: Message) => void;
    onChannelRefreshNeeded?: () => void;
    onChannelShouldSubscribe?: (channelId: string) => void;
    pocketbase?: PocketBase;
    enableNkeysAuth?: boolean;
}

export const useGlobalNatsClient = (options: UseGlobalNatsClientOptions = {}) => {
    const {
        onChannelEvent,
        onNewMessage,
        onChannelRefreshNeeded,
        onChannelShouldSubscribe,
    } = options;

    const [connected, setConnected] = useState(false);
    const [channels, setChannels] = useState<Channel[]>([]);
    const [messages, setMessages] = useState<Map<string, Message[]>>(new Map());
    const [isInitialized, setIsInitialized] = useState(false);
    const managerRef = useRef<NatsClientManager | null>(null);
    const isInitializedRef = useRef(false);

    // Store callbacks in refs to avoid stale closures
    const onChannelEventRef = useRef(onChannelEvent);
    const onNewMessageRef = useRef(onNewMessage);
    const onChannelRefreshNeededRef = useRef(onChannelRefreshNeeded);
    const onChannelShouldSubscribeRef = useRef(onChannelShouldSubscribe);

    // Update callback refs when dependencies change
    useEffect(() => {
        onChannelEventRef.current = onChannelEvent;
        onNewMessageRef.current = onNewMessage;
        onChannelRefreshNeededRef.current = onChannelRefreshNeeded;
        onChannelShouldSubscribeRef.current = onChannelShouldSubscribe;
    }, [onChannelEvent, onNewMessage, onChannelRefreshNeeded, onChannelShouldSubscribe]);

    // Consume global manager; prefer event-based status updates with fallback init
    useEffect(() => {
        const manager = NatsClientManager.getInstance();
        managerRef.current = manager;

        // Mark initialized for consumers
        isInitializedRef.current = true;
        setIsInitialized(true);

        // Wait for NatsInitializer to complete - do NOT initialize from hook
        (async () => {
            try {
                // Wait longer for NatsInitializer to complete
                let attempts = 0;
                const maxAttempts = 50; // 5 seconds total
                while (attempts < maxAttempts && (!manager.getClient() && !manager.isConnected())) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                    attempts++;
                }

                if (!manager.getClient() && !manager.isConnected()) {
                    logger.error('[useGlobalNatsClient] NatsInitializer failed to initialize, attempting fallback');
                    try {
                        await manager.initialize({ pocketbase: pb, enableNkeysAuth: true }, 'useGlobalNatsClient-fallback');
                        logger.log('[useGlobalNatsClient] Fallback initialization completed');
                    } catch (fallbackError) {
                        logger.error('[useGlobalNatsClient] Fallback initialization failed:', fallbackError);
                    }
                } else {
                    logger.log('[useGlobalNatsClient] NatsInitializer completed successfully');
                }
            } catch (e) {
                logger.error('[useGlobalNatsClient] Error waiting for NatsInitializer:', e);
            }
        })();

        // Optionally add a reference while this hook is mounted
        manager.addRef().catch(err => {
            logger.error('[useGlobalNatsClient] Error adding reference:', err);
        });

        // Initialize connection state once and use event-based updates
        const initialConnected = manager.isConnected();
        setConnected(initialConnected);

        const off = manager.addConnectionListener((ok) => {
            console.log(`[useGlobalNatsClient] Connection event: isConnected=${ok}, manager.isConnected()=${manager.isConnected()}`);
            setConnected(ok);
            if (ok) {
                // Flush pending subscriptions when connected
                logger.log(`[useGlobalNatsClient] Connection established, flushing pending subscriptions...`);
                flushPendingSubscriptions();
            }
        });

        return () => {
            off && off();
            if (managerRef.current) {
                managerRef.current.removeRef().catch(error => {
                    logger.error('[useGlobalNatsClient] Error removing reference:', error);
                });
            }
        };
    }, []);

    // Channel management function
    const setChannelList = useCallback((channelList: Channel[]) => {
        setChannels(channelList);
    }, []);

    // Fetch channel history
    const fetchChannelHistory = useCallback(async (channelId: string, limit = 50) => {
        const client = managerRef.current?.getClient();
        if (!client) return;

        try {
            const history = await client.fetchChannelHistory(channelId, channels, limit);
            logger.log(`[useGlobalNatsClient] Fetched ${history.length} messages for ${channelId}`);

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
            logger.error(`[useGlobalNatsClient] Failed to fetch history for ${channelId}:`, err);
        }
    }, [channels]);

    // Append message to state
    const appendMessage = useCallback((channelId: string, incoming: Message) => {
        logger.log(`[useGlobalNatsClient] Received message for ${channelId}:`, incoming);
        setMessages((prev) => {
            const channelMessages = prev.get(channelId) || [];
            if (channelMessages.some((msg) => msg.id === incoming.id)) {
                return prev;
            }
            const newMessages = [...channelMessages, incoming];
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
                    logger.log(`[useGlobalNatsClient] Cleaning up messages for left channels: ${leftChannelIds.join(', ')}`);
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

    // Pending subscriptions queue
    const pendingSubscriptionsRef = useRef<Set<string>>(new Set());

    const flushPendingSubscriptions = useCallback(async () => {
        const client = managerRef.current?.getClient();
        const manager = managerRef.current;

        // Check actual connection state from manager, not just React state
        const actualConnected = manager?.isConnected() || false;

        if (!client || !actualConnected) {
            logger.log(`[useGlobalNatsClient] Skipping flush pending subscriptions - client: ${!!client}, managerConnected: ${actualConnected}, state: ${connected}`);
            return;
        }

        const toProcess = Array.from(pendingSubscriptionsRef.current);
        pendingSubscriptionsRef.current.clear();
        for (const channelId of toProcess) {
            try {
                await client.subscribeToChannel(channelId, (chId, message) => {
                    if (onNewMessageRef.current) onNewMessageRef.current(chId, message);
                    appendMessage(chId, message);
                });
                logger.log(`[useGlobalNatsClient] Flushed pending subscription for channel: ${channelId}`);
                await fetchChannelHistory(channelId);
            } catch (err) {
                logger.error(`[useGlobalNatsClient] Failed to flush pending subscription ${channelId}:`, err);
            }
        }
    }, [appendMessage, connected, fetchChannelHistory]);

    // Subscribe to a channel
    const subscribeToChannel = useCallback(async (channelId: string) => {
        const manager = managerRef.current;
        let client = manager?.getClient();

        // Check actual connection state from manager, not just React state
        let actualConnected = manager?.isConnected() || false;

        // If manager says connected but client is null, wait briefly for client to be available
        if (actualConnected && !client) {
            logger.log(`[useGlobalNatsClient] Manager connected but client null, waiting briefly...`);
            let attempts = 0;
            while (attempts < 10 && actualConnected && !client) { // Wait up to 1 second
                await new Promise(resolve => setTimeout(resolve, 100));
                client = manager?.getClient();
                actualConnected = manager?.isConnected() || false;
                attempts++;
            }
            logger.log(`[useGlobalNatsClient] Waited ${attempts} attempts, client now: ${!!client}`);
        }

        const managerState = manager ? {
            hasClient: !!manager.getClient(),
            isConnected: manager.isConnected(),
            hasConfig: !!manager.getConnectionState().hasConfig
        } : null;

        if (!client || !actualConnected) {
            // queue it for later
            pendingSubscriptionsRef.current.add(channelId);
            logger.warn(`[useGlobalNatsClient] Not connected (client: ${!!client}, managerConnected: ${actualConnected}, state: ${connected}), managerState: ${JSON.stringify(managerState)}, queued subscription for channel: ${channelId}`);
            throw new Error('Not connected to NATS');
        }

        // Check if this is a left DM channel
        const leftChannel = channels.find(ch => ch.id === channelId && ch.isLeft);
        if (leftChannel) {
            logger.log(`[useGlobalNatsClient] Refusing to subscribe to left DM channel ${channelId}`);
            return;
        }

        try {
            await client.subscribeToChannel(channelId, (chId, message) => {
                // Check if this is a message in a left private_message channel
                setChannels(prev => {
                    const channel = prev.find(ch => ch.id === chId);
                    if (channel && (channel.type === 'private_message' || channel.type === 'dm') && channel.isLeft) {
                        logger.log(`[useGlobalNatsClient] Reactivating left private_message channel: ${channel.name}`);
                        const updatedChannels = prev.map(ch => {
                            if (ch.id === chId) {
                                return { ...ch, isLeft: false };
                            }
                            return ch;
                        });

                        // Trigger channel refresh
                        if (onChannelRefreshNeededRef.current) {
                            logger.log(`[useGlobalNatsClient] Triggering channel refresh for reactivated DM`);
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

            logger.log(`[useGlobalNatsClient] Subscribed to channel: ${channelId}`);

            // Fetch history
            await fetchChannelHistory(channelId);
        } catch (err) {
            logger.error(`[useGlobalNatsClient] Failed to subscribe to channel ${channelId}:`, err);
        }
    }, [appendMessage, connected, fetchChannelHistory, channels]);

    // Unsubscribe from a channel
    const unsubscribeFromChannel = (channelId: string) => {
        const client = managerRef.current?.getClient();
        if (client) {
            client.unsubscribeFromChannel(channelId);
            logger.log(`[useGlobalNatsClient] Unsubscribed from channel: ${channelId}`);
        }
    };

    // Publish a message
    const publishMessage = async (channel: string, nickname: string, content: string) => {
        const client = managerRef.current?.getClient();
        if (!client) {
            throw new Error('NATS client not available');
        }

        await client.publishMessage(channel, nickname, content);
    };

    // Subscribe to saved messages
    const subscribeToSavedMessages = useCallback((
        onSavedMessage: (message: SavedMessage) => void,
        onSavedMessageDeleted: (messageId: string) => void
    ) => {
        const client = managerRef.current?.getClient();
        if (!client || !connected) {
            logger.warn('[useGlobalNatsClient] NATS client not available or not connected for saved messages');
            throw new Error('NATS client not available or not connected for saved messages');
        }

        try {
            return client.subscribeToSavedMessages(onSavedMessage, onSavedMessageDeleted);
        } catch (error) {
            logger.error('[useGlobalNatsClient] Failed to subscribe to saved messages:', error);
            throw error;
        }
    }, [connected]);

    // Unsubscribe from saved messages (handled internally)
    const unsubscribeFromSavedMessages = useCallback(() => {
        const client = managerRef.current?.getClient();
        if (client) {
            client.unsubscribeFromSavedMessages();
        }
    }, []);

    // Save a message to channel
    const saveMessageToChannel = useCallback(async (
        content: string,
        contentType: string = 'text',
        title?: string,
        category?: string,
        tags?: string,
        folder?: string,
        sourceInfo?: Record<string, unknown>
    ) => {
        const client = managerRef.current?.getClient();
        if (!client) {
            throw new Error('NATS client not available');
        }

        return await client.saveMessageToChannel(
            content,
            contentType,
            title,
            category,
            tags,
            folder,
            sourceInfo
        );
    }, []);

    // Get saved message (placeholder)
    const getSavedMessage = useCallback((_messageId: string): SavedMessage | undefined => {
        // This would typically fetch from local state or API
        return undefined;
    }, []);

    // Force reconnection (useful for auth changes)
    const forceReconnect = useCallback(async () => {
        if (managerRef.current) {
            try {
                await managerRef.current.forceReconnect();
                logger.log('[useGlobalNatsClient] Forced reconnection completed');
            } catch (error) {
                logger.error('[useGlobalNatsClient] Forced reconnection failed:', error);
            }
        }
    }, []);

    return {
        connected,
        channels,
        messages,
        isInitialized,
        subscribeToChannel,
        unsubscribeFromChannel,
        publishMessage,
        setChannelList,
        subscribeToSavedMessages,
        unsubscribeFromSavedMessages,
        saveMessageToChannel,
        getSavedMessage,
        forceReconnect,
    };
};
