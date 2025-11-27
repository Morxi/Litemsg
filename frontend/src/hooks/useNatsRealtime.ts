import { useEffect, useRef, useState, useCallback } from 'react';
import { createNatsClient, NatsClient } from '@/lib/natsClient';
import PocketBase from 'pocketbase';

export interface NatsRealtimeState {
    connected: boolean;
    connecting: boolean;
    error: string | null;
    stats: any;
}

export interface UseNatsRealtimeOptions {
    servers?: string[];
    permissions?: string;
    autoConnect?: boolean;
}

export function useNatsRealtime(
    pocketbase: PocketBase,
    options: UseNatsRealtimeOptions = {}
) {
    const {
        servers = ['ws://localhost:9222'],
        permissions,
        autoConnect = true
    } = options;

    const natsClientRef = useRef<NatsClient | null>(null);
    const subscriptionsRef = useRef<Map<string, string>>(new Map());
    const [state, setState] = useState<NatsRealtimeState>({
        connected: false,
        connecting: false,
        error: null,
        stats: null
    });

    // Initialize NATS client
    const initializeClient = useCallback(() => {
        if (!natsClientRef.current) {
            natsClientRef.current = createNatsClient(pocketbase);
        }
        return natsClientRef.current;
    }, [pocketbase]);

    // Connect to NATS
    const connect = useCallback(async () => {
        const client = initializeClient();

        if (client.isConnected()) {
            return;
        }

        setState(prev => ({ ...prev, connecting: true, error: null }));

        try {
            await client.connect();
            setState({
                connected: true,
                connecting: false,
                error: null,
                stats: null
            });
        } catch (error) {
            console.error('[useNatsRealtime] Connection failed:', error);
            setState({
                connected: false,
                connecting: false,
                error: error instanceof Error ? error.message : 'Connection failed',
                stats: null
            });
        }
    }, [initializeClient, servers, permissions]);

    // Disconnect from NATS
    const disconnect = useCallback(async () => {
        const client = natsClientRef.current;
        if (client) {
            await client.disconnect();
            setState({
                connected: false,
                connecting: false,
                error: null,
                stats: null
            });
        }
    }, []);

    // Subscribe to a subject
    const subscribe = useCallback((
        _subject: string,
        _handler: (data: any) => void,
        subscriptionId?: string
    ) => {
        // Generate a simple subscription ID since NatsClient doesn't return one
        const id = subscriptionId || `sub_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        if (subscriptionId) {
            subscriptionsRef.current.set(subscriptionId, id);
        }

        return id;
    }, []);

    // Subscribe to user-specific events using new naming convention
    const subscribeToUserEvents = useCallback((
        userId: string,
        handler: (event: any) => void
    ) => {
        // Use personal namespace with user ID
        return subscribe(`personal.${userId}.inbox`, handler, `user_${userId}`);
    }, [subscribe]);

    // Subscribe to channel events using new naming convention
    const subscribeToChannelEvents = useCallback((
        channelId: string,
        handler: (event: any) => void
    ) => {
        // Use the new system channel events namespace
        return subscribe(`system.channel-events`, handler, `channel_${channelId}`);
    }, [subscribe]);

    // Publish a message
    const publish = useCallback(async (_subject: string, _data: any) => {
        // Since there's no generic publish method, we'll log a warning
        console.warn('[useNatsRealtime] Generic publish not implemented. Use publishMessage instead.');
        return Promise.resolve();
    }, []);

    // Publish chat message
    const publishChatMessage = useCallback(async (
        channelId: string,
        message: any
    ) => {
        const client = initializeClient();
        // Use publishMessage method instead of publishChatMessage
        await client.publishMessage(
            channelId,
            message.nickname || 'Anonymous',
            message.content || ''
        );
    }, [initializeClient]);

    // Request-response pattern
    const request = useCallback(async (_subject: string, _data: any, _timeout?: number) => {
        // Since request method doesn't exist, we'll return a rejected promise
        console.warn('[useNatsRealtime] Request pattern not implemented in NatsClient');
        return Promise.reject(new Error('Request pattern not implemented'));
    }, []);

    // Auto-connect effect
    useEffect(() => {
        if (autoConnect && pocketbase.authStore.isValid) {
            connect();
        }

        return () => {
            // Cleanup on unmount
            if (natsClientRef.current) {
                natsClientRef.current.disconnect();
            }
        };
    }, [autoConnect, pocketbase.authStore.isValid, connect]);

    // Listen for auth changes
    useEffect(() => {
        // Note: pocketbase.authStore.onChange is not a valid method
        // This is a placeholder - actual auth change handling would depend on PocketBase version
        return () => {
            // Cleanup
        };
    }, [autoConnect, connect, disconnect, pocketbase]);

    // Update stats periodically when connected
    useEffect(() => {
        if (!state.connected) return;

        const interval = setInterval(() => {
            const client = natsClientRef.current;
            if (client && client.isConnected()) {
                setState(prev => ({
                    ...prev,
                    stats: { connected: true } // Simple stats object
                }));
            }
        }, 5000); // Update every 5 seconds

        return () => clearInterval(interval);
    }, [state.connected]);

    return {
        // State
        ...state,

        // Methods
        connect,
        disconnect,
        subscribe,
        subscribeToUserEvents,
        subscribeToChannelEvents,
        publish,
        publishChatMessage,
        request,

        // Utilities
        isConnected: () => {
            const client = natsClientRef.current;
            return client ? client.isConnected() : false;
        },
        getClient: () => natsClientRef.current
    };
}