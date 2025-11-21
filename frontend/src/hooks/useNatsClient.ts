import { generateUUID } from '@/lib/utils';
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
    type: 'public' | 'dm';
    max_members: number;
    role?: 'owner' | 'admin' | 'member'; // User's role in this channel (if member)
    sort_order: number; // User's custom sort order
    message_count: number;
    target_user?: { // For DM channels only
        id: string;
        nickname: string;
        avatar?: string;
    };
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
        console.warn("Failed to load NATS config from PocketBase:", error);
    }

    return computeDefaultWsUrl();
};

export const useNatsClient = () => {
    const [connected, setConnected] = useState(false);
    const [channels, setChannels] = useState<Channel[]>([]);
    const [messages, setMessages] = useState<Map<string, Message[]>>(new Map());
    const ncRef = useRef<NatsConnection | null>(null);
    const subscriptionsRef = useRef<Map<string, Subscription>>(new Map());
    const codecRef = useRef(JSONCodec<Message>());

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
                    console.log('Connected to NATS WebSocket', serverUrl);

                    // Fetch available channels
                    fetchChannels();

                    // Handle connection closed
                    (async () => {
                        await nc.closed();
                        if (!disposed) {
                            setConnected(false);
                            console.log('NATS connection closed');
                        }
                    })();
                } catch (err) {
                    if (!disposed) {
                        console.error('Failed to connect to NATS:', err);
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
    }, []);

    const fetchChannels = async () => {
        try {
            const response = await fetch('/api/channels');
            if (response.ok) {
                const data = await response.json();
                // Backend returns categorized channels, we need to flatten them
                const allChannels = [
                    ...(data.public_channels || []),
                    ...(data.private_channels || []),
                    ...(data.dm_channels || [])
                ];
                setChannels(allChannels);
            }
        } catch (err) {
            console.error('Failed to fetch channels:', err);
            setChannels([]); // Set to empty array on error to prevent map errors
        }
    };

    const refreshChannels = async () => {
        await fetchChannels();
    };

    const fetchChannelHistory = useCallback(async (channelId: string, limit = HISTORY_LIMIT) => {
        try {
            console.log(`[NATS] Fetching history for channel: ${channelId}`);

            // Find the channel to determine if it's persisted
            const channel = channels.find(ch => ch.id === channelId);
            const isPersisted = channel?.persist_messages ?? false;

            // Use the appropriate endpoint based on persistence setting
            const endpoint = isPersisted
                ? `/api/channels/${channelId}/messages/persisted?limit=${limit}`
                : `/api/channels/${channelId}/messages?limit=${limit}`;

            console.log(`[NATS] Using endpoint: ${endpoint} (persisted: ${isPersisted})`);

            const response = await fetch(endpoint);
            if (!response.ok) {
                console.error(`Failed to fetch history for ${channelId}:`, response.statusText);
                return;
            }
            const history: Message[] = await response.json();
            console.log(`[NATS] Fetched ${history.length} messages for ${channelId}`);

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
            console.error(`Failed to fetch history for ${channelId}:`, err);
        }
    }, [channels]);

    const appendMessage = useCallback((channelId: string, incoming: Message) => {
        console.log(`[NATS] Received message for ${channelId}:`, incoming);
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

    const subscribeToChannel = useCallback(async (channelId: string) => {
        if (!ncRef.current || !connected) {
            console.error('Not connected to NATS');
            return;
        }

        const subject = `chat.${channelId}`;
        console.log(`[NATS] Subscribing to ${subject}`);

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
                console.log(`[NATS] Started listening loop for ${channelId}`);
                for await (const msg of sub) {
                    try {
                        const message = codecRef.current.decode(msg.data) as Message;
                        appendMessage(channelId, message);
                    } catch (err) {
                        console.error('Failed to decode message:', err);
                    }
                }
                console.log(`[NATS] Stopped listening loop for ${channelId}`);
            })();

            console.log(`Subscribed to channel: ${channelId}`);
        } catch (err) {
            console.error(`Failed to subscribe to channel ${channelId}:`, err);
        }

        // THEN fetch history
        await fetchChannelHistory(channelId);

    }, [appendMessage, connected, fetchChannelHistory]);

    const unsubscribeFromChannel = (channelId: string) => {
        const sub = subscriptionsRef.current.get(channelId);
        if (sub) {
            sub.unsubscribe();
            subscriptionsRef.current.delete(channelId);
            console.log(`Unsubscribed from channel: ${channelId}`);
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

    const createChannel = async (name: string, description: string) => {
        try {
            const response = await fetch('/api/channels', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ name, description }),
            });

            if (response.ok) {
                const newChannel = await response.json();
                setChannels((prev) => [...prev, newChannel]);
                return newChannel;
            } else {
                // Try to get error message from response
                let errorMessage = 'Failed to create channel';
                try {
                    const errorData = await response.json();
                    if (errorData.message) {
                        errorMessage = errorData.message;
                    } else if (errorData.data?.message) {
                        errorMessage = errorData.data.message;
                    }
                } catch {
                    // If parsing fails, use status text
                    errorMessage = `Failed to create channel: ${response.statusText}`;
                }
                throw new Error(errorMessage);
            }
        } catch (err) {
            console.error('Failed to create channel:', err);
            throw err;
        }
    };

    return {
        connected,
        channels,
        messages,
        subscribeToChannel,
        unsubscribeFromChannel,
        publishMessage,
        createChannel,
        refreshChannels,
    };
};
