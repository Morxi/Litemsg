import { generateUUID } from '@/lib/utils';
import { logger } from '@/lib/logger';
import { apiRequest } from '@/lib/api';
import { createNatsProxyConnection, type ProxyNatsConnection } from '@/lib/nats-proxy-client';
import type { Message } from '@/lib/nats-proxy-client';
import { useCallback, useEffect, useRef, useState } from 'react';

// Extended SavedMessage interface with additional properties
export interface SavedMessage {
    id: string;
    messageId: string;
    channelId: string;
    channelName: string;
    senderNickname: string;
    senderPubkey?: string;
    content: string;
    messageType: 'text' | 'image' | 'file' | 'system';
    originalTimestamp: string;
    attachments?: Array<{
        id: string;
        type: string;
        url: string;
        filename: string;
        size: number;
    }>;
    category?: string;
    tags?: string[];
    notes?: string;
    starred: boolean;
    groupId?: string;
    savedAt: string;
    created: string;
    updated: string;
}

export interface ChannelEvent {
    type: 'created' | 'updated' | 'deleted' | 'member_added' | 'member_removed';
    channel_id: string;
    channel?: {
        id: string;
        name: string;
        description: string;
        type?: string;
        is_private?: boolean;
        persist_messages?: boolean;
        allow_guest_messages?: boolean;
        allow_guest_uploads?: boolean;
        max_members?: number;
        createdAt: string;
    };
    user_id?: string;
    createdAt: string;
    createdBy?: string;
}

export interface Channel {
    id: string;
    name: string;
    description: string;
    createdAt: string;
    created: string;
    updated: string;
    persist_messages: boolean;
    allow_guest_messages: boolean;
    allow_guest_uploads: boolean;
    is_private: boolean;
    type: 'public' | 'private_message' | 'owner' | 'group' | 'conversation' | 'dm';
    max_members: number;
    role?: 'owner' | 'admin' | 'member';
    sort_order: number;
    message_count: number;
    isLeft?: boolean;
    require_auth_to_send?: boolean;
    allowed_senders?: 'all' | 'members' | 'admins' | 'owners';
    target_user?: {
        id: string;
        nickname: string;
        avatar?: string;
    } | undefined;
    conversation_type?: 'private_message' | 'group';
}

interface UseNatsClientOptions {
    onChannelEvent?: (event: ChannelEvent) => void;
    onNewMessage?: (channelId: string, message: Message) => void;
    onChannelRefreshNeeded?: () => void;
    onChannelShouldSubscribe?: (channelId: string) => void;
}

export const useNatsClient = (options: UseNatsClientOptions = {}) => {
    const { onChannelEvent, onNewMessage, onChannelRefreshNeeded, onChannelShouldSubscribe } = options;
    const [connected, setConnected] = useState(false);
    const [channels, setChannels] = useState<Channel[]>([]);
    const [messages, setMessages] = useState<Map<string, Message[]>>(new Map());
    const ncRef = useRef<ProxyNatsConnection | null>(null);
    const subscriptionsRef = useRef<Map<string, string>>(new Map());

    useEffect(() => {
        let disposed = false;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

        const startConnection = async () => {
            if (disposed) {
                return;
            }

            const connectToNats = async () => {
                try {
                    // Use our proxy connection instead of direct NATS connection
                    const nc = await createNatsProxyConnection();
                    ncRef.current = nc;
                    setConnected(true);
                    logger.log('Connected to NATS Proxy');

                    // Set up connection status monitoring
                    const statusInterval = setInterval(() => {
                        if (ncRef.current) {
                            const isConnected = ncRef.current.isConnected;
                            if (isConnected !== connected) {
                                setConnected(isConnected);
                            }
                        }
                    }, 1000);

                    // Cleanup function
                    return () => {
                        clearInterval(statusInterval);
                    };

                } catch (err) {
                    if (!disposed) {
                        logger.error('Failed to connect to NATS Proxy:', err);
                        setConnected(false);
                        reconnectTimer = setTimeout(connectToNats, 3000);
                    }
                }
            };

            connectToNats();
        };

        startConnection();

        return () => {
            disposed = true;
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
            }
            if (ncRef.current) {
                ncRef.current.close().catch(console.error);
            }
        };
    }, [connected]);

    const subscribeToChannel = useCallback(async (channelId: string, channelInfo?: Channel) => {
        if (!ncRef.current || !ncRef.current.isConnected) {
            logger.warn('Cannot subscribe: NATS not connected');
            return;
        }

        try {
            // For conversation and dm types, subscribe via user topic
            if (channelInfo && (channelInfo.type === 'conversation' || channelInfo.type === 'dm')) {
                await subscribeToConversationChannel(channelId, channelInfo);
                return;
            }

            // Subscribe to the exact channel subject
            const subject = `chat.${channelId}`;

            // Check if already subscribed
            if (subscriptionsRef.current.has(subject)) {
                return;
            }

            const subscriptionId = await ncRef.current.subscribe(subject, (msg) => {
                logger.log(`[NATS] Message received from ${channelId}:`, msg);

                // Filter messages by channel
                if (msg.channel === channelId) {
                    // Add message to state
                    setMessages(prev => {
                        const channelMessages = prev.get(channelId) || [];
                        const updatedMessages = [...channelMessages, msg];
                        return new Map(prev.set(channelId, updatedMessages));
                    });

                    // Call the message handler
                    if (onNewMessage) {
                        onNewMessage(channelId, msg);
                    }
                }
            });

            subscriptionsRef.current.set(subject, subscriptionId);
            logger.log(`[NATS] Subscribed to channel: ${channelId}`);

        } catch (error) {
            logger.error(`Failed to subscribe to channel ${channelId}:`, error);
        }
    }, [onNewMessage]);

    // Subscribe to conversation channel via user-specific topic
    const subscribeToConversationChannel = useCallback(async (channelId: string, channelInfo: Channel) => {
        try {
            // For conversations, we need to subscribe to the user's temporary topic for conversation updates
            // This requires getting the user's topic from NATS KV first
            logger.log(`[NATS] Attempting to subscribe to conversation ${channelId}`);

            // For now, we'll implement a simple approach by subscribing to conversation-specific subjects
            // The backend will handle routing conversation messages through user topics
            const conversationSubject = `user.conversation.${channelId}`;

            // Check if already subscribed
            if (subscriptionsRef.current.has(conversationSubject)) {
                logger.log(`[NATS] Already subscribed to conversation ${channelId}`);
                return;
            }

            const subscriptionId = await ncRef.current.subscribe(conversationSubject, (msg) => {
                logger.log(`[NATS] Conversation message received from ${channelId}:`, msg);

                // Filter messages by conversation ID
                if (msg.channel && msg.channel.includes(channelId)) {
                    // Add message to state
                    setMessages(prev => {
                        const channelMessages = prev.get(channelId) || [];
                        const updatedMessages = [...channelMessages, msg];
                        return new Map(prev.set(channelId, updatedMessages));
                    });

                    // Call the message handler
                    if (onNewMessage) {
                        onNewMessage(channelId, msg);
                    }
                }
            });

            subscriptionsRef.current.set(conversationSubject, subscriptionId);
            logger.log(`[NATS] Subscribed to conversation: ${channelId} via subject: ${conversationSubject}`);

        } catch (error) {
            logger.error(`Failed to subscribe to conversation channel ${channelId}:`, error);
            // Fallback: don't subscribe to NATS for conversations, rely on REST API polling
            logger.log(`[NATS] Falling back to REST API for conversation ${channelId}`);
        }
    }, [onNewMessage]);

    const unsubscribeFromChannel = useCallback(async (channelId: string, channelInfo?: Channel) => {
        if (!ncRef.current || !ncRef.current.isConnected) {
            return;
        }

        try {
            // Determine the correct subject to unsubscribe from
            let subject: string;

            if (channelInfo && (channelInfo.type === 'conversation' || channelInfo.type === 'dm')) {
                subject = `user.conversation.${channelId}`;
            } else {
                subject = `chat.${channelId}`;
            }

            const subscriptionId = subscriptionsRef.current.get(subject);

            if (subscriptionId) {
                await ncRef.current.unsubscribe(subject);
                subscriptionsRef.current.delete(subject);
                logger.log(`[NATS] Unsubscribed from ${channelInfo?.type || 'channel'} ${channelId}`);
            }
        } catch (error) {
            logger.error(`Failed to unsubscribe from ${channelInfo?.type || 'channel'} ${channelId}:`, error);
        }
    }, []);

    const publishMessage = useCallback(async (channelId: string, message: Omit<Message, 'id' | 'timestamp'>) => {
        if (!ncRef.current || !ncRef.current.isConnected) {
            throw new Error('NATS not connected');
        }

        const fullMessage: Message = {
            ...message,
            id: generateUUID(),
            timestamp: new Date().toISOString(),
        };

        const subject = `chat.${channelId}.message`;
        await ncRef.current.publish(subject, fullMessage);

        return fullMessage;
    }, []);

    const loadChannels = useCallback(async (): Promise<Channel[]> => {
        try {
            const response = await apiRequest('/api/channels', {
                method: 'GET',
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();
            const loadedChannels = data.items || [];

            setChannels(loadedChannels);
            logger.log(`Loaded ${loadedChannels.length} channels`);
            return loadedChannels;
        } catch (error) {
            logger.error('Failed to load channels:', error);
            return [];
        }
    }, []);

    const loadMessages = useCallback(async (channelId: string, offset = 0, limit = 50): Promise<Message[]> => {
        try {
            const response = await apiRequest(`/api/channels/${channelId}/messages?offset=${offset}&limit=${limit}`, {
                method: 'GET',
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();
            const loadedMessages = data.items || [];

            // Update messages state
            setMessages(prev => {
                const currentMessages = prev.get(channelId) || [];
                const updatedMessages = offset === 0
                    ? loadedMessages
                    : [...loadedMessages, ...currentMessages];
                return new Map(prev.set(channelId, updatedMessages));
            });

            logger.log(`Loaded ${loadedMessages.length} messages for channel ${channelId}`);
            return loadedMessages;
        } catch (error) {
            logger.error(`Failed to load messages for channel ${channelId}:`, error);
            return [];
        }
    }, []);

    // Cleanup messages when channel changes
    useEffect(() => {
        return () => {
            subscriptionsRef.current.clear();
        };
    }, []);

    return {
        connected,
        channels,
        messages,
        subscribeToChannel,
        unsubscribeFromChannel,
        publishMessage,
        loadChannels,
        loadMessages,
        nc: ncRef.current,
    };
};