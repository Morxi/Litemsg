import { generateUUID } from '@/lib/utils';
import { logger } from '@/lib/logger';
import { apiRequest } from '@/lib/api';
// No Saved Messages alias handling; always use real channel IDs
import { connect, JSONCodec, type NatsConnection, type Subscription } from 'nats.ws';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface Message {
    id: string;
    channel: string;
    nickname: string;
    content: string;
    timestamp: string;
    pubkey?: string;
    edited?: boolean;
    is_mention?: boolean;
    is_private?: boolean;
    sender_type?: 'user' | 'bot' | 'system';
}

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
    tags?: string[]; // Add tags property
    notes?: string;
    starred: boolean;
    groupId?: string; // Add groupId property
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
    role?: 'owner' | 'admin' | 'member'; // User's role in this channel (if member)
    sort_order: number; // User's custom sort order
    message_count: number;
    isLeft?: boolean; // Whether the user has left/left the channel
    require_auth_to_send?: boolean; // Whether authentication is required to send messages
    allowed_senders?: 'all' | 'members' | 'admins' | 'owners'; // Who can send messages
    target_user?: { // For DM/conversations, the other user's info
        id: string;
        nickname: string;
        avatar?: string;
    } | undefined;
    conversation_type?: 'private_message' | 'group';
}

const HISTORY_LIMIT = 50;

interface NatsConfigResponse {
    nats_ws_url?: string;
    nats_ws_domain?: string;
}

const computeDefaultWsUrl = (): string => {
    if (typeof window !== "undefined") {
        const protocol = window.location.protocol === "https:" ? "wss" : "ws";
        const host = window.location.hostname || "localhost";
        const port = import.meta.env.VITE_NATS_WS_PORT ?? "8223";
        const portSegment = port ? `:${port}` : "";
        return `${protocol}://${host}${portSegment}`;
    }
    return "ws://localhost:8223";
};

const normalizeWsTarget = (value?: string | null): string | null => {
    if (!value) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^wss?:\/\//i.test(trimmed)) {
        return trimmed;
    }
    const protocol = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss" : "ws";
    if (trimmed.startsWith("//")) {
        return `${protocol}:${trimmed}`;
    }
    return `${protocol}://${trimmed}`;
};

const resolveNatsWsUrl = async (): Promise<string> => {
    const explicitUrl = import.meta.env.VITE_NATS_WS_URL;
    if (explicitUrl) {
        return explicitUrl;
    }

    try {
        const response = await fetch("/api/config");
        if (response.ok) {
            const data: NatsConfigResponse = await response.json();
            const direct = normalizeWsTarget(data.nats_ws_url);
            if (direct) {
                return direct;
            }
            const domainBased = normalizeWsTarget(data.nats_ws_domain);
            if (domainBased) {
                return domainBased;
            }
        }
    } catch (error) {
        logger.warn("Failed to load NATS config from PocketBase:", error);
    }

    return computeDefaultWsUrl();
};

interface UseNatsClientOptions {
    onChannelEvent?: (event: ChannelEvent) => void;
    onNewMessage?: (channelId: string, message: Message) => void;
    onChannelRefreshNeeded?: () => void; // Callback to trigger channel refresh
    onChannelShouldSubscribe?: (channelId: string) => void; // Callback to trigger channel subscription
}

export const useNatsClient = (options: UseNatsClientOptions = {}) => {
    const { onChannelEvent, onNewMessage, onChannelRefreshNeeded, onChannelShouldSubscribe } = options;
    const [connected, setConnected] = useState(false);
    const [channels, setChannels] = useState<Channel[]>([]);
    const [messages, setMessages] = useState<Map<string, Message[]>>(new Map());
    const ncRef = useRef<NatsConnection | null>(null);
    const subscriptionsRef = useRef<Map<string, Subscription>>(new Map());
    const codecRef = useRef(JSONCodec<Message>());
    const eventCodecRef = useRef(JSONCodec<ChannelEvent>());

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
        let disposed = false;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        const subs = subscriptionsRef.current;

        const startConnection = async () => {
            const serverUrl = await resolveNatsWsUrl();
            if (disposed) {
                return;
            }

            const connectToNats = async () => {
                try {
                    const nc = await connect({
                        servers: serverUrl,
                        maxReconnectAttempts: -1,
                    });

                    ncRef.current = nc;
                    setConnected(true);
                    logger.log('Connected to NATS WebSocket', serverUrl);

                    // Subscribe to system channel events for real-time updates
                    const systemEventsSub = nc.subscribe('system.channels.>');
                    (async () => {
                        for await (const msg of systemEventsSub) {
                            try {
                                const event = eventCodecRef.current.decode(msg.data);
                                logger.log(`[NATS] Channel event received:`, event);

                                // 使用最新的回调引用
                                if (onChannelEventRef.current) {
                                    onChannelEventRef.current(event);
                                }

                                // Handle channel creation event for local state
                                if (event.type === 'created' && event.channel) {
                                    setChannels(prev => {
                                        // Check if channel already exists
                                        const exists = prev.some(ch => ch.id === event.channel!.id);
                                        if (exists) return prev;

                                        // Determine channel type based on available data
                                        const isDM = event.channel!.name.startsWith('dm_') ||
                                                   event.channel!.type === 'dm' ||
                                                   event.channel!.type === 'private_message' ||
                                                   event.channel!.description?.includes('Direct message with');

                                        const isSavedMessages = event.channel!.name === 'Saved Messages';

                                        // Add new channel to the list using event data with smart defaults
                                        const newChannel: Channel = {
                                            id: event.channel!.id,
                                            name: event.channel!.name,
                                            description: event.channel!.description,
                                            createdAt: event.channel!.createdAt,
                                            created: event.channel!.createdAt,
                                            updated: event.channel!.createdAt,
                                            persist_messages: event.channel!.persist_messages ?? (isDM || isSavedMessages),
                                            allow_guest_messages: event.channel!.allow_guest_messages ?? !isDM,
                                            allow_guest_uploads: event.channel!.allow_guest_uploads ?? !isDM,
                                            is_private: event.channel!.is_private ?? isDM,
                                            type: (event.channel!.type ?? (isDM ? 'private_message' : isSavedMessages ? 'owner' : 'public')) as Channel['type'],
                                            max_members: event.channel!.max_members ?? (isDM ? 2 : 1000),
                                            sort_order: 999999, // Put at the end
                                            message_count: 0,
                                            role: 'member' as const, // Default role for new channels
                                        };

                                        // Add conversation_type only for DMs
                                        if (isDM) {
                                            newChannel.conversation_type = 'private_message';
                                        }

                                        logger.log(`[NATS] Added new channel from event:`, newChannel);
                                        const updatedChannels = [...prev, newChannel];

                                        // 触发自动订阅
                                        if (connectedRef.current && onChannelShouldSubscribeRef.current) {
                                            logger.log(`[NATS] Triggering auto-subscription to new channel: ${newChannel.id}`);
                                            onChannelShouldSubscribeRef.current(newChannel.id);
                                        }

                                        return updatedChannels;
                                    });
                                }

                                // Handle member_added event - when user is added to a channel (e.g., DM creation)
                                if (event.type === 'member_added' && event.channel_id) {
                                    logger.log(`[NATS] User added to channel ${event.channel_id}`);

                                    // 触发频道刷新
                                    if (onChannelRefreshNeededRef.current) {
                                        logger.log(`[NATS] Triggering channel refresh for new DM`);
                                        onChannelRefreshNeededRef.current();
                                    }
                                }

                                // Handle member_removed event - when user leaves a channel (for DM reactivation)
                                if (event.type === 'member_removed' && event.channel_id) {
                                    logger.log(`[NATS] User removed from channel ${event.channel_id}`);

                                    // For private_message channels, mark as left instead of removing from list
                                    setChannels(prev => {
                                        const updatedChannels = prev.map(ch => {
                                            if (ch.id === event.channel_id && (ch.type === 'private_message' || ch.type === 'dm')) {
                                                logger.log(`[NATS] Marking private_message channel as left: ${ch.name}`);
                                                return { ...ch, isLeft: true };
                                            }
                                            return ch;
                                        });
                                        return updatedChannels;
                                    });
                                }
                            } catch (error) {
                                logger.error('[NATS] Failed to decode channel event:', error);
                            }
                        }
                    })();

                    // Handle connection closed
                    (async () => {
                        await nc.closed();
                        if (!disposed) {
                            setConnected(false);
                            logger.log('NATS connection closed');
                        }
                    })();
                } catch (err) {
                    if (!disposed) {
                        logger.error('Failed to connect to NATS:', err);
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

            subs.forEach((sub) => {
                sub.unsubscribe();
            });
            subs.clear();

            if (ncRef.current) {
                ncRef.current.close();
            }
        };
    }, []); // 保持空依赖数组，因为我们使用 ref 来获取最新的回调

  
    // Channel management function - allows external components to set channels
    const setChannelList = useCallback((channelList: Channel[]) => {
        setChannels(channelList);
    }, []);

    const fetchChannelHistory = useCallback(async (channelId: string, limit = HISTORY_LIMIT) => {
        try {
            logger.log(`[NATS] Fetching history for channel: ${channelId}`);

            // Expect real channel IDs everywhere

            // Find the channel to determine if it's persisted
            let channel = channels.find(ch => ch.id === channelId);
            let isPersisted = channel?.persist_messages ?? false;

            // Check if this is a left DM channel that user no longer has access to
            const leftChannel = channels.find(ch => ch.id === channelId && ch.isLeft);
            if (leftChannel) {
                logger.log(`[NATS] Detected attempt to access left DM channel ${channelId}, cleaning up`);
                // Clear messages for this channel
                setMessages(prev => {
                    const newMap = new Map(prev);
                    newMap.delete(channelId);
                    return newMap;
                });
                // Clear selected channel if it's the current one
                if (typeof window !== 'undefined') {
                    // This will be handled by the parent component
                    logger.log(`[NATS] Left DM channel ${channelId} accessed, should be cleaned up by parent`);
                }
                return;
            }

            // Check if this is a special system channel that doesn't need API lookup
            if (channelId === 'saved-messages' || channelId === 'discover') {
                logger.log(`[NATS] Skipping API lookup for ${channelId} system channel`);
                return;
            }

            // If channel not found locally, try to fetch channel info from API
            if (!channel) {
                try {
                    logger.log(`[NATS] Channel ${channelId} not found locally, fetching from API`);

                    let channelData: any = null;
                    let fetchedFromConversation = false;

                    try {
                        channelData = await apiRequest<any>({
                            method: 'GET',
                            path: `/channels/${channelId}`,
                        });
                        isPersisted = channelData.persist_messages ?? false;
                        logger.log(`[NATS] Fetched channel info: persist_messages=${isPersisted}`);
                    } catch (channelError) {
                        logger.log(`[NATS] Channel lookup failed, trying conversations API`, channelError);
                        // If not found in channels, try conversations API (for DMs/conversations)
                        try {
                            channelData = await apiRequest<any>({
                                method: 'GET',
                                path: `/conversations/${channelId}`,
                            });
                            fetchedFromConversation = true;
                            // For conversations, we consider them as persisted by default
                            isPersisted = true;
                            logger.log(`[NATS] Fetched conversation info: type=${channelData.type}`);
                        } catch (conversationError) {
                            logger.log(`[NATS] Failed to fetch channel/conversation info, cleaning up`, conversationError);
                            // Channel not accessible, clean up
                            setMessages(prev => {
                                const newMap = new Map(prev);
                                newMap.delete(channelId);
                                return newMap;
                            });
                            return;
                        }
                    }

                    // Ensure proper string decoding for fetched channel data
                    const decodeString = (str: string): string => {
                        if (!str) return '';
                        try {
                            // Fix potential double-encoded strings
                            let decoded = str;
                            // If string appears to be URL-encoded, decode it
                            if (str.includes('%') || str.includes('\\u')) {
                                // Handle URL-encoded components
                                decoded = decodeURIComponent(str);
                                // Handle Unicode escape sequences
                                decoded = decoded.replace(/\\u([0-9a-fA-F]{4})/g, (_match, hex) => {
                                    return String.fromCharCode(parseInt(hex, 16));
                                });
                            }
                            return decoded;
                        } catch (error) {
                            logger.warn('Failed to decode fetched channel string:', str, error);
                            return str;
                        }
                    };

                    // Update channel info with fetched data for the endpoint selection logic below
                    const rawType = (channelData.type || 'public') as Channel['type'];
                    const normalizedType: Channel['type'] = fetchedFromConversation ? 'conversation' : rawType;
                    const createdAt = channelData.createdAt || channelData.created || new Date().toISOString();
                    channel = {
                        id: channelData.id,
                        name: decodeString(channelData.name || ''),
                        description: decodeString(channelData.description || ''),
                        createdAt,
                        created: createdAt,
                        updated: channelData.updated || createdAt,
                        persist_messages: isPersisted,
                        allow_guest_messages: fetchedFromConversation ? false : (channelData.allow_guest_messages || false),
                        allow_guest_uploads: fetchedFromConversation ? false : (channelData.allow_guest_uploads || false),
                        is_private: fetchedFromConversation ? true : (channelData.is_private || false),
                        type: normalizedType,
                        max_members: channelData.max_members || (fetchedFromConversation ? (channelData.max_members || 2) : 1000),
                        role: 'member',
                        sort_order: 0,
                        message_count: channelData.message_count || 0,
                        require_auth_to_send: channelData.require_auth_to_send || false,
                        allowed_senders: channelData.allowed_senders || 'all',
                        target_user: fetchedFromConversation && channelData.target_user ? {
                            id: channelData.target_user.id,
                            nickname: decodeString(channelData.target_user.nickname || ''),
                            avatar: channelData.target_user.avatar
                        } : undefined
                    };

                    // Add conversation_type for fetched conversations
                    if (fetchedFromConversation) {
                        const inferredConversationType: Channel['conversation_type'] =
                            channelData.type === 'group' ? 'group' : 'private_message';
                        channel.conversation_type = inferredConversationType;
                    }
                } catch (error) {
                    logger.log(`[NATS] Error fetching channel info, cleaning up:`, error);
                    // Clean up on error
                    setMessages(prev => {
                        const newMap = new Map(prev);
                        newMap.delete(channelId);
                        return newMap;
                    });
                    return;
                }
            }

            // Use the appropriate endpoint based on channel type
            let apiPath: string;
            const isConversationChannel =
                !!channel &&
                (channel.type === 'conversation' ||
                    channel.type === 'private_message' ||
                    channel.type === 'dm' ||
                    typeof channel.conversation_type !== 'undefined');

            if (isConversationChannel) {
                // For conversations (DMs or groups), use the conversations API
                apiPath = `/conversations/${channelId}/messages?limit=${limit}`;
                logger.log(
                    `[NATS] Using conversation endpoint: /api${apiPath} (type: ${channel?.type}, conversation_type: ${channel?.conversation_type || 'unknown'})`
                );
            } else {
                // For regular channels, use the channels API
                apiPath = isPersisted
                    ? `/channels/${channelId}/messages/persisted?limit=${limit}`
                    : `/channels/${channelId}/messages?limit=${limit}`;
                logger.log(`[NATS] Using channel endpoint: /api${apiPath} (persisted: ${isPersisted})`);
            }

            let history: Message[] = [];
            try {
                // For persisted messages endpoint, use fetch directly (no auth required)
                if (apiPath.includes('/messages/persisted')) {
                    const response = await fetch(`/api${apiPath}`);
                    if (!response.ok) {
                        throw new Error(`Failed to fetch persisted messages: ${response.statusText}`);
                    }
                    const data = await response.json();
                    history = Array.isArray(data) ? data : [];
                } else {
                    // For other endpoints that require authentication
                    const data = await apiRequest<Message[]>({
                        method: 'GET',
                        path: apiPath,
                    });
                    history = Array.isArray(data) ? data : [];
                }
            } catch (error) {
                logger.error(`Failed to fetch history for ${channelId}:`, error);
                return;
            }
            logger.log(`[NATS] Fetched ${history.length} messages for ${channelId}`);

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
            logger.error(`Failed to fetch history for ${channelId}:`, err);
        }
    }, [channels]);

    const appendMessage = useCallback((channelId: string, incoming: Message) => {
        logger.log(`[NATS] Received message for ${channelId}:`, incoming);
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
        if (!ncRef.current || !connected) {
            logger.error('Not connected to NATS');
            return;
        }

        // Skip subscription for special system channels that don't need NATS
        if (channelId === 'saved-messages' || channelId === 'discover') {
            logger.log(`[NATS] Skipping NATS subscription for system channel: ${channelId}`);
            return;
        }

        // Check if this is a left DM channel that user no longer has access to
        const leftChannel = channels.find(ch => ch.id === channelId && ch.isLeft);
        if (leftChannel) {
            logger.log(`[NATS] Refusing to subscribe to left DM channel ${channelId}`);
            // Clear any existing subscription
            const existingSub = subscriptionsRef.current.get(channelId);
            if (existingSub) {
                existingSub.unsubscribe();
                subscriptionsRef.current.delete(channelId);
            }
            return;
        }

        const subject = `chat.${channelId}`;
        logger.log(`[NATS] Subscribing to ${subject}`);

        // Unsubscribe if already subscribed
        const existingSub = subscriptionsRef.current.get(channelId);
        if (existingSub) {
            existingSub.unsubscribe();
        }

        // Subscribe FIRST to ensure no messages are missed during history fetch
        try {
            const sub = ncRef.current.subscribe(subject);
            subscriptionsRef.current.set(channelId, sub);

            // Process messages
            (async () => {
                logger.log(`[NATS] Started listening loop for ${channelId}`);
                for await (const msg of sub) {
                    try {
                        const message = codecRef.current.decode(msg.data) as Message;

                        // Check if this is a message in a left private_message channel - if so, reactivate it
                        setChannels(prev => {
                            const channel = prev.find(ch => ch.id === channelId);
                            if (channel && (channel.type === 'private_message' || channel.type === 'dm') && channel.isLeft) {
                                logger.log(`[NATS] Reactivating left private_message channel: ${channel.name}`);
                                const updatedChannels = prev.map(ch => {
                                    if (ch.id === channelId) {
                                        return { ...ch, isLeft: false };
                                    }
                                    return ch;
                                });

                                // Trigger channel refresh to get updated channel info
                                if (onChannelRefreshNeeded) {
                                    logger.log(`[NATS] Triggering channel refresh for reactivated DM`);
                                    onChannelRefreshNeeded();
                                }

                                return updatedChannels;
                            }
                            return prev;
                        });

                        // 使用最新的回调引用
                        if (onNewMessageRef.current) {
                            onNewMessageRef.current(channelId, message);
                        }

                        appendMessage(channelId, message);
                    } catch (err) {
                        logger.error('Failed to decode message:', err);
                    }
                }
                logger.log(`[NATS] Stopped listening loop for ${channelId}`);
            })();

            logger.log(`Subscribed to channel: ${channelId}`);
        } catch (err) {
            logger.error(`Failed to subscribe to channel ${channelId}:`, err);
        }

        // THEN fetch history
        await fetchChannelHistory(channelId);

    }, [appendMessage, connected, fetchChannelHistory]);

    const unsubscribeFromChannel = (channelId: string) => {
        const sub = subscriptionsRef.current.get(channelId);
        if (sub) {
            sub.unsubscribe();
            subscriptionsRef.current.delete(channelId);
            logger.log(`Unsubscribed from channel: ${channelId}`);
        }
    };

    const publishMessage = async (channel: string, nickname: string, content: string) => {
        if (!ncRef.current || !connected) {
            throw new Error('Not connected to NATS');
        }

        const message: Message = {
            id: generateUUID(),
            channel,
            nickname,
            content,
            timestamp: new Date().toISOString(),
        };

        const subject = `chat.${channel}`;

        ncRef.current.publish(subject, codecRef.current.encode(message));
    };

    // Saved Messages functionality
    const subscribeToSavedMessages = useCallback((
        onSavedMessage: (message: SavedMessage) => void,
        onSavedMessageDeleted: (messageId: string) => void
    ) => {
        if (!ncRef.current || !connected) {
            logger.warn('Not connected to NATS for saved messages');
            throw new Error('NATS not connected for saved messages');
        }

        const subject = 'saved-messages.updates';
        logger.log(`[NATS] Subscribing to saved messages: ${subject}`);

        try {
            const sub = ncRef.current.subscribe(subject);

            (async () => {
                for await (const msg of sub) {
                    try {
                        const data = codecRef.current.decode(msg.data) as any;

                        if (data.type === 'saved' && data.message) {
                            onSavedMessage(data.message as SavedMessage);
                        } else if (data.type === 'deleted' && data.messageId) {
                            onSavedMessageDeleted(data.messageId);
                        }
                    } catch (err) {
                        logger.error('Failed to decode saved message:', err);
                    }
                }
            })();
        } catch (err) {
            logger.error('Failed to subscribe to saved messages:', err);
        }
    }, [connected]);

    const unsubscribeFromSavedMessages = useCallback(() => {
        // This would typically store the subscription reference for cleanup
        // For now, this is handled in the cleanup useEffect
    }, []);

    const saveMessageToChannel = useCallback(async (
        content: string,
        contentType: string = 'text',
        title?: string,
        category?: string,
        tags?: string,
        folder?: string,
        sourceInfo?: Record<string, any>
    ) => {
        try {
            // Build request body with new schema
            const requestBody: any = {
                content: content, // Required
                contentType: contentType, // Required
            };

            // Only include optional fields if they have values
            if (title) {
                requestBody.title = title;
            }
            if (category) {
                requestBody.category = category;
            }
            if (tags) {
                requestBody.tags = tags;
            }
            if (folder) {
                requestBody.folder = folder;
            }
            if (sourceInfo) {
                requestBody.sourceInfo = sourceInfo;
            }

            const response = await apiRequest({
                method: 'POST',
                path: '/messages/save',
                body: requestBody,
            });

            logger.info('Message saved successfully:', response);
            return response;
        } catch (error) {
            logger.error('Failed to save message:', error);
            throw error;
        }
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
