import { generateUUID } from '@/lib/utils';
import { connect, JSONCodec, type NatsConnection, type Subscription } from 'nats.ws';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface Message {
    id: string;
    channel: string;
    nickname: string;
    content: string;
    timestamp: string;
    type?: string; // "message", "update", "delete"
    edited?: boolean;
    pubkey?: string; // Ed25519 public key for verified messages
    signature?: string; // Ed25519 signature
}

export interface Channel {
    id: string;
    name: string;
    description: string;
    persist_messages: boolean;
    message_count: number;
    created: string;
}

const HISTORY_LIMIT = 50;

const resolveNatsWsUrl = (): string => {
    const explicitUrl = import.meta.env.VITE_NATS_WS_URL;
    if (explicitUrl) {
        return explicitUrl;
    }

    if (typeof window !== "undefined") {
        const protocol = window.location.protocol === "https:" ? "wss" : "ws";
        const host = window.location.hostname || "localhost";
        const port = import.meta.env.VITE_NATS_WS_PORT ?? "8223";
        const portSegment = port ? `:${port}` : "";
        return `${protocol}://${host}${portSegment}`;
    }

    return "ws://localhost:8223";
};

export const useNatsClient = () => {
    const [connected, setConnected] = useState(false);
    const [channels, setChannels] = useState<Channel[]>([]);
    const [messages, setMessages] = useState<Map<string, Message[]>>(new Map());
    const ncRef = useRef<NatsConnection | null>(null);
    const subscriptionsRef = useRef<Map<string, Subscription>>(new Map());
    const codecRef = useRef(JSONCodec<Message>());

    useEffect(() => {
        const connectToNats = async () => {
            try {
                const nc = await connect({
                    servers: resolveNatsWsUrl(),
                    maxReconnectAttempts: -1,
                });

                ncRef.current = nc;
                setConnected(true);
                console.log('Connected to NATS WebSocket');

                // Fetch available channels
                fetchChannels();

                // Handle connection closed
                (async () => {
                    await nc.closed();
                    setConnected(false);
                    console.log('NATS connection closed');
                })();
            } catch (err) {
                console.error('Failed to connect to NATS:', err);
                setConnected(false);
                // Retry connection
                setTimeout(connectToNats, 3000);
            }
        };

        connectToNats();

        const subs = subscriptionsRef.current;

        return () => {
            // Cleanup subscriptions
            subs.forEach((sub) => {
                sub.unsubscribe();
            });
            subs.clear();

            // Close connection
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
                setChannels(data);
            }
        } catch (err) {
            console.error('Failed to fetch channels:', err);
        }
    };

    const mergeMessageBatch = useCallback((channelId: string, incoming: Message[]) => {
        if (!incoming || incoming.length === 0) {
            return;
        }

        setMessages((prev) => {
            const existing = prev.get(channelId) || [];
            const existingIds = new Set(existing.map((msg) => msg.id));
            let changed = false;

            const merged = [...existing];
            for (const msg of incoming) {
                if (!existingIds.has(msg.id)) {
                    merged.push(msg);
                    changed = true;
                }
            }

            if (!changed) {
                return prev;
            }

            merged.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

            const next = new Map(prev);
            next.set(channelId, merged);
            return next;
        });
    }, []);

    const fetchChannelHistory = useCallback(async (channelId: string, limit = HISTORY_LIMIT) => {
        try {
            console.log(`[NATS] Fetching history for channel: ${channelId}`);
            const response = await fetch(`/api/channels/${channelId}/messages?limit=${limit}`);
            if (!response.ok) {
                console.error(`Failed to fetch history for ${channelId}:`, response.statusText);
                return;
            }
            const history: Message[] = await response.json();
            console.log(`[NATS] Fetched ${history.length} messages for ${channelId}`);

            mergeMessageBatch(channelId, history);
        } catch (err) {
            console.error(`Failed to fetch history for ${channelId}:`, err);
        }
    }, [mergeMessageBatch]);

    const fetchPersistedMessages = useCallback(async (channelId: string, limit = HISTORY_LIMIT) => {
        try {
            console.log(`[NATS] Fetching persisted history for channel: ${channelId}`);
            const response = await fetch(`/api/channels/${channelId}/messages/persisted?limit=${limit}`);
            if (!response.ok) {
                console.error(`Failed to fetch persisted history for ${channelId}:`, response.statusText);
                return;
            }
            const persisted: Message[] = await response.json();
            console.log(`[NATS] Fetched ${persisted.length} persisted messages for ${channelId}`);

            mergeMessageBatch(channelId, persisted);
        } catch (err) {
            console.error(`Failed to fetch persisted messages for ${channelId}:`, err);
        }
    }, [mergeMessageBatch]);

    const appendMessage = useCallback((channelId: string, incoming: Message) => {
        console.log(`[NATS] Received message for ${channelId}:`, incoming);
        
        // Handle different message types
        if (incoming.type === 'update') {
            // Update existing message
            setMessages((prev) => {
                const existing = prev.get(channelId) || [];
                const updated = existing.map((msg) => {
                    if (msg.id === incoming.id) {
                        return { ...msg, content: incoming.content, edited: true };
                    }
                    return msg;
                });
                const next = new Map(prev);
                next.set(channelId, updated);
                return next;
            });
        } else if (incoming.type === 'delete') {
            // Remove message
            setMessages((prev) => {
                const existing = prev.get(channelId) || [];
                const filtered = existing.filter((msg) => msg.id !== incoming.id);
                const next = new Map(prev);
                next.set(channelId, filtered);
                return next;
            });
        } else {
            // Regular message - add to list
            mergeMessageBatch(channelId, [incoming]);
        }
    }, [mergeMessageBatch]);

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
        const channelConfig = channels.find((ch) => ch.id === channelId);
        if (channelConfig?.persist_messages) {
            await fetchPersistedMessages(channelId);
        }
        await fetchChannelHistory(channelId);

    }, [appendMessage, channels, connected, fetchChannelHistory, fetchPersistedMessages]);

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

    const createChannel = async (name: string, description: string, persistMessages = true) => {
        try {
            const response = await fetch('/api/channels', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name,
                    description,
                    persist_messages: persistMessages
                }),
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

    const deleteChannel = async (channelId: string) => {
        try {
            console.log(`[NATS Client] Deleting channel: ${channelId}`);
            const response = await fetch(`/api/channels/${channelId}`, {
                method: 'DELETE',
            });

            if (response.ok) {
                // Remove channel from local state
                setChannels((prev) => prev.filter(c => c.id !== channelId));

                // Clean up messages for this channel
                setMessages((prev) => {
                    const newMap = new Map(prev);
                    newMap.delete(channelId);
                    return newMap;
                });

                // Unsubscribe if currently subscribed
                unsubscribeFromChannel(channelId);
                console.log(`[NATS Client] Channel deleted successfully: ${channelId}`);
                return true;
            } else {
                // Try to get error message from response
                let errorMessage = 'Failed to delete channel';
                try {
                    const errorData = await response.json();
                    if (errorData.message) {
                        errorMessage = errorData.message;
                    } else if (errorData.data?.message) {
                        errorMessage = errorData.data.message;
                    }
                } catch {
                    // If parsing fails, use status text
                    errorMessage = `Failed to delete channel: ${response.statusText}`;
                }
                throw new Error(errorMessage);
            }
        } catch (err) {
            console.error('Failed to delete channel:', err);
            throw err;
        }
    };

    const updateChannel = async (channelId: string, description: string, persistMessages: boolean) => {
        try {
            console.log(`[NATS Client] Updating channel: ${channelId}`);
            const response = await fetch(`/api/channels/${channelId}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    description,
                    persist_messages: persistMessages
                }),
            });

            if (response.ok) {
                const updatedChannel = await response.json();
                setChannels((prev) => prev.map(c => c.id === channelId ? updatedChannel : c));
                console.log(`[NATS Client] Channel updated successfully: ${channelId}`);
                return updatedChannel;
            } else {
                let errorMessage = 'Failed to update channel';
                try {
                    const errorData = await response.json();
                    if (errorData.message) {
                        errorMessage = errorData.message;
                    } else if (errorData.data?.message) {
                        errorMessage = errorData.data.message;
                    }
                } catch {
                    errorMessage = `Failed to update channel: ${response.statusText}`;
                }
                throw new Error(errorMessage);
            }
        } catch (err) {
            console.error('Failed to update channel:', err);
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
        deleteChannel,
        updateChannel,
        fetchPersistedMessages,
        refreshChannels: fetchChannels,
    };
};

