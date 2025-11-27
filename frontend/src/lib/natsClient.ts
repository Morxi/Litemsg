import { createUser } from "@nats-io/nkeys";
import type { ConnectionOptions, NatsConnection, Subscription } from "nats.ws";
import { connect, JSONCodec, jwtAuthenticator } from "nats.ws";
import PocketBase from 'pocketbase';

// Types
export interface ChannelData {
    id: string;
    name: string;
    description?: string;
    type: 'public' | 'private' | 'conversation' | 'direct';
    persist_messages?: boolean;
    target_user?: string;
    created?: string;
    updated?: string;
    createdAt?: string;
    allow_guest_messages?: boolean;
    allow_guest_uploads?: boolean;
    is_private?: boolean;
    max_members?: number;
    message_count?: number;
    require_auth_to_send?: boolean;
    allowed_senders?: 'all' | 'members' | 'admins' | 'owners';
    [key: string]: unknown;
}

export interface ConversationData {
    id: string;
    type: 'direct' | 'group';
    target_user?: {
        id: string;
        nickname: string;
        avatar?: string;
    } | string;
    created?: string;
    updated?: string;
    max_members?: number;
    [key: string]: unknown;
}

export interface SaveMessageRequest {
    content: string;
    contentType: string;
    title?: string;
    category?: string;
    tags?: string;
    folder?: string;
    sourceInfo?: Record<string, unknown>;
}

export interface SaveMessageResponse {
    success: boolean;
    messageId: string;
    savedAt: string;
    [key: string]: unknown;
}

export interface NatsAuthData {
    jwt: string;
    userKp: { getSeed(): string | Uint8Array; getPublicKey(): string };
    expiresAt: number;
}

export interface DecodedMessageData {
    type: 'saved' | 'deleted';
    message?: SavedMessage;
    messageId?: string;
    [key: string]: unknown;
}
export interface NatsAuthResponse {
    jwt: string;
    expires_at: number;
    permissions: string[];
    error?: string;
}

export interface NatsAuthRequest {
    user_public_key: string;
}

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

interface NatsConfigResponse {
    nats_ws_url?: string;
    nats_ws_domain?: string;
}

type WsConnectionOptions = ConnectionOptions & {
    wsFactory?: (url: string, opts: ConnectionOptions) => Promise<{
        socket: WebSocket;
        encrypted: boolean;
    }>;
};

const HISTORY_LIMIT = 50;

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

export class NatsClient {
    private nc: NatsConnection | null = null;
    private pb: PocketBase;
    private messageCodec = JSONCodec<Message>();
    private eventCodec = JSONCodec<ChannelEvent>();
    private reconnectAttempts = 0;
    private maxReconnectAttempts = 5;
    private reconnectDelay = 1000;
    private subscriptions: Map<string, Subscription> = new Map();
    private enableNkeysAuth: boolean = true;
    private jwtRefreshTimer: NodeJS.Timeout | null = null;
    private closedListeners: Set<(err?: unknown) => void> = new Set();
    private currentAuthData: NatsAuthData | null = null;
    private savedMessagesSubscription: Subscription | null = null;
    private natsAuthConfigured: boolean | null = null;

    constructor(pocketbase: PocketBase, enableNkeysAuth: boolean = true) {
        this.pb = pocketbase;
        this.enableNkeysAuth = enableNkeysAuth;
    }

    
    /**
     * Request NATS JWT using Ed25519 signature authentication
     */
    private async requestNatsJwt(userPublicKey: string): Promise<NatsAuthResponse> {
        try {
            // Use Ed25519 signature authentication like our other API calls
            const { signMessage: actualSign, getPublicKey, getPrivateKey } = await import('./crypto');

            const privateKey = getPrivateKey();
            if (!privateKey) {
                throw new Error('No private key available for NATS authentication');
            }

            // Get the user's Ed25519 public key (hex) for signature verification
            const userEd25519PublicKey = getPublicKey();
            if (!userEd25519PublicKey) {
                throw new Error('No public key available for NATS authentication');
            }

            const requestBody = JSON.stringify({
                user_public_key: userPublicKey,
            } as NatsAuthRequest);
            const timestamp = Math.floor(Date.now() / 1000).toString(); // Use seconds like other API calls

            // Create signature message using the format: METHOD|PATH|BODY|TIMESTAMP
            const natsAuthMessage = `POST|/api/nats-auth|${requestBody}|${timestamp}`;
            const signature = await actualSign(natsAuthMessage, privateKey);

            const response = await fetch('/api/nats-auth', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Pubkey': userEd25519PublicKey, // Use the user's Ed25519 public key (hex) for signature verification
                    'X-Signature': signature,
                    'X-Timestamp': timestamp,
                },
                body: requestBody,
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.error || 'Failed to get NATS JWT');
            }

            return await response.json();
        } catch (error) {
            console.error('[NatsClient] Failed to request NATS JWT:', error);
            throw error;
        }
    }

    /**
     * Resolve NATS WebSocket URL from configuration
     */
    private async resolveNatsWsUrl(): Promise<string> {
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
    }

    /**
     * Determine whether backend supports NATS JWT issuance.
     */
    private async checkNatsAuthConfigured(force = false): Promise<boolean> {
        if (!this.enableNkeysAuth) {
            this.natsAuthConfigured = false;
            return false;
        }

        if (!force && this.natsAuthConfigured !== null) {
            return this.natsAuthConfigured;
        }

        try {
            const { signMessage: actualSign, getPublicKey, getPrivateKey } = await import('./crypto');
            const privateKey = getPrivateKey();
            const publicKey = getPublicKey();

            if (!privateKey || !publicKey) {
                throw new Error('Missing local key material for NATS auth status check');
            }

            const timestamp = Math.floor(Date.now() / 1000).toString();
            const statusMessage = `GET|/api/nats-auth/status||${timestamp}`;
            const signature = await actualSign(statusMessage, privateKey);

            const response = await fetch('/api/nats-auth/status', {
                method: 'GET',
                headers: {
                    'X-Pubkey': publicKey,
                    'X-Signature': signature,
                    'X-Timestamp': timestamp,
                },
            });

            if (!response.ok) {
                throw new Error(`Status request failed: ${response.status} ${response.statusText}`);
            }

            const data = await response.json();
            const configured = !!data?.nats_configured;
            this.natsAuthConfigured = configured;

            if (!configured) {
                console.warn('[NatsClient] Backend reports NATS auth is not configured; skipping JWT mode');
            }

            return configured;
        } catch (error) {
            console.warn('[NatsClient] Failed to check NATS auth status:', error);
            this.natsAuthConfigured = false;
            return false;
        }
    }

    /**
     * Connect to NATS with enhanced authentication logic
     */
    async connect(): Promise<void> {
        try {
            const serverUrl = await this.resolveNatsWsUrl();
            console.log(`[NatsClient] Connecting to NATS at: ${serverUrl}`);

            let connectionOptions: WsConnectionOptions = {
                servers: serverUrl,
                maxReconnectAttempts: -1,
                debug: true,
            };

            const hasSession = this.pb && (this.pb.authStore.isValid || this.pb.authStore.token);
            const canAttemptAuth = this.enableNkeysAuth && !!hasSession && await this.checkNatsAuthConfigured();

            // Use NKeys authentication if enabled, backend supports it, and PocketBase auth data is available
            if (canAttemptAuth) {
                console.log('[NatsClient] Setting up NKeys authentication');

                // Generate temporary user key pair
                const userKp = createUser();
                const userPublicKey = userKp.getPublicKey();

                console.log('[NatsClient] Generated user key pair, public key:', userPublicKey);

                try {
                    // Request JWT from PocketBase backend - backend will assign appropriate permissions
                    const authResponse = await this.requestNatsJwt(userPublicKey);

                    if (authResponse.error) {
                        throw new Error(`NATS auth failed: ${authResponse.error}`);
                    }

                    if (!authResponse.jwt) {
                        throw new Error('NATS auth failed: No JWT received from backend');
                    }

                    console.log('[NatsClient] Got NATS JWT, expires at:', new Date(authResponse.expires_at * 1000));
                    console.log('[NatsClient] Permissions:', authResponse.permissions);

                    // Store authentication data for refresh
                    this.currentAuthData = {
                        jwt: authResponse.jwt,
                        userKp: userKp,
                        expiresAt: authResponse.expires_at * 1000, // Convert to milliseconds
                    };

                    // Setup JWT refresh timer (refresh 30 minutes before expiry)
                    const refreshInMs = this.currentAuthData.expiresAt - Date.now() - (30 * 60 * 1000);
                    if (refreshInMs > 0) {
                        this.scheduleJwtRefresh(refreshInMs);
                    }

                    console.log('[NatsClient] NKeys authentication configured successfully');

                    connectionOptions = {
                        ...connectionOptions,
                        authenticator: jwtAuthenticator(
                            () => {
                                console.log('[NatsClient] Authenticator: Providing JWT');
                                return this.currentAuthData?.jwt || authResponse.jwt;
                            },
                            () => {
                                console.log('[NatsClient] Authenticator: Providing Seed');
                                const kp = this.currentAuthData?.userKp || userKp;
                                const seed = kp.getSeed();
                                if (typeof seed === 'string') {
                                    return new TextEncoder().encode(seed);
                                }
                                return seed;
                            }
                        ),
                    };
                } catch (authError) {
                    console.error('[NatsClient] NKeys authentication failed:', authError);
                    if (authError instanceof Error && authError.message?.includes('NATS Account signing key not available')) {
                        this.natsAuthConfigured = false;
                    }

                    // Fall back to no authentication if NKeys auth fails
                    console.warn('[NatsClient] Falling back to no authentication mode');
                }
            } else {
                if (!this.enableNkeysAuth) {
                    console.log('[NatsClient] NKeys authentication disabled via configuration');
                } else if (!hasSession) {
                    console.log('[NatsClient] PocketBase session not valid, skipping NKeys authentication');
                } else {
                    console.log('[NatsClient] Backend not configured for NKeys authentication, continuing without JWT');
                }
                // Fall back to no authentication - NATS connection will still work but without auth
            }

            this.nc = await connect(connectionOptions);
            console.log('Connected to NATS WebSocket', serverUrl);

            // Reset reconnect attempts on successful connection
            this.reconnectAttempts = 0;

            // Listen for connection events
            this.setupConnectionHandlers();

        } catch (error) {
            console.error('[NatsClient] Failed to connect to NATS:', error);
            // Sanity: ensure nc is nulled on failure
            this.nc = null;
            throw error;
        }
    }

    /**
     * Setup connection event handlers and system event subscriptions
     */
    private setupConnectionHandlers(): void {
        if (!this.nc) return;

        this.nc.closed().then((err) => {
            console.log('[NatsClient] NATS connection closed:', err);
            // Notify registered listeners
            for (const cb of this.closedListeners) {
                try { cb(err); } catch (e) { console.error('[NatsClient] closed listener error:', e); }
            }
        });

        // Note: disconnected() and reconnected() events are not available in nats.ws
        // These would need to be handled differently if needed

        // Subscribe to system channel events for real-time updates
        this.setupSystemEventSubscription();
    }

    /**
     * Subscribe to connection closed event (used by manager)
     */
    addClosedListener(cb: (err?: unknown) => void): () => void {
        this.closedListeners.add(cb);
        return () => {
            this.closedListeners.delete(cb);
        };
    }

    /**
     * Setup system event subscription
     */
    private setupSystemEventSubscription(): void {
        if (!this.nc) return;

        // Use new naming convention for system channel events
        const systemEventsSub = this.nc.subscribe('system.channel-events');
        (async () => {
            for await (const msg of systemEventsSub) {
                try {
                    const event = this.eventCodec.decode(msg.data);
                    console.log(`[NatsClient] Channel event received:`, event);
                    // This will be handled by the hook
                } catch (error) {
                    console.error('[NatsClient] Failed to decode channel event:', error);
                }
            }
        })();
    }

    /**
     * Handle reconnection logic
     */
    private async handleReconnect(): Promise<void> {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error('[NatsClient] Max reconnection attempts reached');
            return;
        }

        this.reconnectAttempts++;
        const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1); // Exponential backoff

        console.log(`[NatsClient] Attempting reconnection ${this.reconnectAttempts}/${this.maxReconnectAttempts} in ${delay}ms`);

        setTimeout(async () => {
            try {
                await this.connect();
            } catch (error) {
                console.error('[NatsClient] Reconnection failed:', error);
                this.handleReconnect(); // Try again
            }
        }, delay);
    }

    
    /**
     * Subscribe to a channel with message handling
     */
    async subscribeToChannel(
        channelId: string,
        onMessage?: (channelId: string, message: Message) => void
    ): Promise<void> {
        if (!this.nc) {
            throw new Error('Not connected to NATS');
        }

        // Skip subscription for special system channels that don't need NATS
        if (channelId === 'saved-messages' || channelId === 'discover') {
            console.log(`[NatsClient] Skipping NATS subscription for system channel: ${channelId}`);
            return;
        }

        // Use new naming convention - this should be updated based on channel type
        // For now, we'll use a default pattern - this will need to be enhanced
        // to check if channel is public, private, or conversation
        let subject: string;

        // Basic logic to determine subject prefix - can be enhanced with channel metadata
        if (channelId.startsWith('conv_') || channelId.startsWith('dm_')) {
            subject = `conversation.${channelId}`;
        } else {
            // Default to public-channel for most channels
            subject = `public-channel.${channelId}`;
        }

        console.log(`[NatsClient] Subscribing to ${subject}`);

        // Unsubscribe if already subscribed
        const existingSub = this.subscriptions.get(channelId);
        if (existingSub) {
            existingSub.unsubscribe();
        }

        try {
            const sub = this.nc.subscribe(subject);
            this.subscriptions.set(channelId, sub);

            // Process messages
            (async () => {
                console.log(`[NatsClient] Started listening loop for ${channelId}`);
                for await (const msg of sub) {
                    try {
                        const message = this.messageCodec.decode(msg.data) as Message;
                        if (onMessage) {
                            onMessage(channelId, message);
                        }
                    } catch (err) {
                        console.error('Failed to decode message:', err);
                    }
                }
                console.log(`[NatsClient] Stopped listening loop for ${channelId}`);
            })();

            console.log(`[NatsClient] Subscribed to channel: ${channelId}`);
        } catch (err) {
            console.error(`[NatsClient] Failed to subscribe to channel ${channelId}:`, err);
        }
    }

    /**
     * Unsubscribe from a channel
     */
    unsubscribeFromChannel(channelId: string): void {
        const sub = this.subscriptions.get(channelId);
        if (sub) {
            sub.unsubscribe();
            this.subscriptions.delete(channelId);
            console.log(`[NatsClient] Unsubscribed from channel: ${channelId}`);
        }
    }

    /**
     * Subscribe to saved messages
     */
    subscribeToSavedMessages(
        onSavedMessage: (message: SavedMessage) => void,
        onSavedMessageDeleted: (messageId: string) => void
    ): () => void {
        if (!this.nc) {
            throw new Error('Not connected to NATS');
        }

        // This will need to be updated to use personal namespace with user ID
        // For now, we'll keep the old approach but this should be enhanced
        // to subscribe to personal.{userId}.saved-messages
        const subject = 'personal.saved-messages.updates'; // Temporary - should include user ID
        console.log(`[NatsClient] Subscribing to saved messages: ${subject}`);

        try {
            const sub = this.nc.subscribe(subject);
            this.savedMessagesSubscription = sub;

            (async () => {
                try {
                    for await (const msg of sub) {
                        try {
                            const data = this.messageCodec.decode(msg.data) as unknown as DecodedMessageData;

                            if (data.type === 'saved' && data.message) {
                                onSavedMessage(data.message as SavedMessage);
                            } else if (data.type === 'deleted' && data.messageId) {
                                onSavedMessageDeleted(data.messageId);
                            }
                        } catch (err) {
                            console.error('Failed to decode saved message:', err);
                        }
                    }
                } catch (loopError) {
                    console.error('[NatsClient] Saved messages subscription loop error:', loopError);
                }
            })().catch(err => {
                console.error('[NatsClient] Saved messages subscription failed:', err);
            });

            return () => {
                if (this.savedMessagesSubscription === sub) {
                    this.savedMessagesSubscription = null;
                }
                try {
                    sub.unsubscribe();
                } catch (err) {
                    console.error('[NatsClient] Failed to unsubscribe from saved messages:', err);
                }
            };
        } catch (err) {
            console.error('Failed to subscribe to saved messages:', err);
            throw err;
        }
    }

    /**
     * Unsubscribe from saved message updates
     */
    unsubscribeFromSavedMessages(): void {
        if (this.savedMessagesSubscription) {
            try {
                this.savedMessagesSubscription.unsubscribe();
            } catch (err) {
                console.error('[NatsClient] Failed to unsubscribe from saved messages:', err);
            } finally {
                this.savedMessagesSubscription = null;
            }
        }
    }

    /**
     * Publish a chat message to a channel
     */
    async publishMessage(channel: string, nickname: string, content: string): Promise<void> {
        if (!this.nc) {
            throw new Error('Not connected to NATS');
        }

        const message: Message = {
            id: this.generateUUID(),
            channel,
            nickname,
            content,
            timestamp: new Date().toISOString(),
        };

        // Use new naming convention - determine subject based on channel type
        let subject: string;
        if (channel.startsWith('conv_') || channel.startsWith('dm_')) {
            subject = `conversation.${channel}`;
        } else {
            // Default to public-channel for most channels
            subject = `public-channel.${channel}`;
        }

        this.nc.publish(subject, this.messageCodec.encode(message));
    }

    /**
     * Generate a UUID for message IDs
     */
    private generateUUID(): string {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    /**
     * Fetch channel history from API
     */
    async fetchChannelHistory(channelId: string, channels: Channel[], limit = HISTORY_LIMIT): Promise<Message[]> {
        try {
            console.log(`[NatsClient] Fetching history for channel: ${channelId}`);

            // Find the channel to determine if it's persisted
            let channel = channels.find(ch => ch.id === channelId);
            let isPersisted = channel?.persist_messages ?? false;

            // Check if this is a left DM channel that user no longer has access to
            const leftChannel = channels.find(ch => ch.id === channelId && ch.isLeft);
            if (leftChannel) {
                console.log(`[NatsClient] Detected attempt to access left DM channel ${channelId}, cleaning up`);
                return [];
            }

            // Check if this is a special system channel that doesn't need API lookup
            if (channelId === 'saved-messages' || channelId === 'discover') {
                console.log(`[NatsClient] Skipping API lookup for ${channelId} system channel`);
                return [];
            }

            // If channel not found locally, try to fetch channel info from API
            if (!channel) {
                try {
                    console.log(`[NatsClient] Channel ${channelId} not found locally, fetching from API`);

                    let channelData: ChannelData | ConversationData | null = null;
                    let fetchedFromConversation = false;

                    try {
                        channelData = await this.apiRequest<ChannelData>({
                            method: 'GET',
                            path: `/channels/${channelId}`,
                        });
                        isPersisted = channelData.persist_messages ?? false;
                        console.log(`[NatsClient] Fetched channel info: persist_messages=${isPersisted}`);
                    } catch (channelError) {
                        console.log(`[NatsClient] Channel lookup failed, trying conversations API`, channelError);
                        // If not found in channels, try conversations API (for DMs/conversations)
                        try {
                            channelData = await this.apiRequest<ConversationData>({
                                method: 'GET',
                                path: `/conversations/${channelId}`,
                            });
                            fetchedFromConversation = true;
                            // For conversations, we consider them as persisted by default
                            isPersisted = true;
                            console.log(`[NatsClient] Fetched conversation info: type=${channelData.type}`);
                        } catch (conversationError) {
                            console.log(`[NatsClient] Failed to fetch channel/conversation info, cleaning up`, conversationError);
                            return [];
                        }
                    }

                    if (!channelData) {
                        console.log(`[NatsClient] No channel data found for ${channelId}`);
                        return [];
                    }

                    // Update channel info with fetched data
                    const decodeString = (str: string): string => {
                        if (!str) return '';
                        try {
                            let decoded = str;
                            if (str.includes('%') || str.includes('\\u')) {
                                decoded = decodeURIComponent(str);
                                decoded = decoded.replace('/\\u([0-9a-fA-F]{4})/g', (_match, hex) => {
                                    return String.fromCharCode(parseInt(hex, 16));
                                });
                            }
                            return decoded;
                        } catch (error) {
                            console.warn('Failed to decode fetched channel string:', str, error);
                            return str;
                        }
                    };

                    const createdAt = (channelData as any).createdAt || (channelData as any).created || new Date().toISOString();
                    channel = {
                        id: (channelData as any).id || '',
                        name: decodeString((channelData as any).name || ''),
                        description: decodeString((channelData as any).description || ''),
                        createdAt,
                        created: createdAt,
                        updated: (channelData as any).updated || createdAt,
                        persist_messages: isPersisted,
                        allow_guest_messages: fetchedFromConversation ? false : ((channelData as any).allow_guest_messages || false),
                        allow_guest_uploads: fetchedFromConversation ? false : ((channelData as any).allow_guest_uploads || false),
                        is_private: fetchedFromConversation ? true : ((channelData as any).is_private || false),
                        type: fetchedFromConversation ? 'conversation' : ((channelData as any).type || 'public') as Channel['type'],
                        max_members: (channelData as any).max_members || (fetchedFromConversation ? ((channelData as any).max_members || 2) : 1000),
                        role: 'member',
                        sort_order: 0,
                        message_count: (channelData as any).message_count || 0,
                        require_auth_to_send: (channelData as any).require_auth_to_send || false,
                        allowed_senders: (channelData as any).allowed_senders || 'all',
                        target_user: fetchedFromConversation && (channelData as any).target_user && typeof (channelData as any).target_user === 'object' ? {
                            id: (channelData as any).target_user.id,
                            nickname: decodeString((channelData as any).target_user.nickname || ''),
                            avatar: (channelData as any).target_user.avatar || undefined
                        } : undefined
                    };

                    if (fetchedFromConversation && channel) {
                        const inferredConversationType: Channel['conversation_type'] =
                            channelData.type === 'group' ? 'group' : 'private_message';
                        channel.conversation_type = inferredConversationType;
                    }
                } catch (error) {
                    console.log(`[NatsClient] Error fetching channel info, cleaning up:`, error);
                    return [];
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
                apiPath = `/conversations/${channelId}/messages?limit=${limit}`;
                console.log(`[NatsClient] Using conversation endpoint: /api${apiPath}`);
            } else {
                apiPath = isPersisted
                    ? `/channels/${channelId}/messages/persisted?limit=${limit}`
                    : `/channels/${channelId}/messages?limit=${limit}`;
                console.log(`[NatsClient] Using channel endpoint: /api${apiPath} (persisted: ${isPersisted})`);
            }

            let history: Message[] = [];
            try {
                if (apiPath.includes('/messages/persisted')) {
                    const response = await fetch(`/api${apiPath}`);
                    if (!response.ok) {
                        throw new Error(`Failed to fetch persisted messages: ${response.statusText}`);
                    }
                    const data = await response.json();
                    history = Array.isArray(data) ? data : [];
                } else {
                    const data = await this.apiRequest<Message[]>({ 
                        method: 'GET',
                        path: apiPath,
                    });
                    history = Array.isArray(data) ? data : [];
                }
            } catch (error) {
                console.error(`Failed to fetch history for ${channelId}:`, error);
                return [];
            }
            console.log(`[NatsClient] Fetched ${history.length} messages for ${channelId}`);

            return history;
        } catch (err) {
            console.error(`Failed to fetch history for ${channelId}:`, err);
            return [];
        }
    }

    /**
     * Helper method for API requests
     */
    private async apiRequest<T>(options: {
        method: string;
        path: string;
        body?: unknown;
        headers?: Record<string, string>;
    }): Promise<T> {
        const { method, path, body, headers = {} } = options;

        const requestHeaders: Record<string, string> = {
            'Content-Type': 'application/json',
            ...headers,
        };

        // Add auth token if available
        if (this.pb.authStore.isValid) {
            requestHeaders['Authorization'] = this.pb.authStore.token;
        }

        const response = await fetch(`/api${path}`, {
            method,
            headers: requestHeaders,
            body: body ? JSON.stringify(body) : null,
        });

        if (!response.ok) {
            const error = await response.json().catch(() => ({ error: 'Unknown error' }));
            throw new Error(error.error || `API request failed: ${response.statusText}`);
        }

        return response.json();
    }

    /**
     * Save a message to channel
     */
    async saveMessageToChannel(
        content: string,
        contentType: string = 'text',
        title?: string,
        category?: string,
        tags?: string,
        folder?: string,
        sourceInfo?: Record<string, unknown>
    ): Promise<SaveMessageResponse> {
        try {
            const requestBody: SaveMessageRequest = {
                content: content,
                contentType: contentType,
            };

            if (title) requestBody.title = title;
            if (category) requestBody.category = category;
            if (tags) requestBody.tags = tags;
            if (folder) requestBody.folder = folder;
            if (sourceInfo) requestBody.sourceInfo = sourceInfo;

            const response = await this.apiRequest<SaveMessageResponse>({
                method: 'POST',
                path: '/messages/save',
                body: requestBody,
            });

            console.info('Message saved successfully:', response);
            return response;
        } catch (error) {
            console.error('Failed to save message:', error);
            throw error;
        }
    }

    /**
     * Get connection status
     */
    isConnected(): boolean {
        return this.nc !== null && !this.nc.isClosed();
    }

    /**
     * Schedule JWT refresh
     */
    private scheduleJwtRefresh(refreshInMs: number): void {
        if (this.jwtRefreshTimer) {
            clearTimeout(this.jwtRefreshTimer);
        }

        this.jwtRefreshTimer = setTimeout(async () => {
            try {
                console.log('[NatsClient] Refreshing NATS JWT...');
                await this.refreshNatsJwt();
            } catch (error) {
                console.error('[NatsClient] Failed to refresh JWT:', error);
                // Schedule retry in 5 minutes
                this.scheduleJwtRefresh(5 * 60 * 1000);
            }
        }, refreshInMs);
    }

    /**
     * Refresh NATS JWT
     */
    private async refreshNatsJwt(): Promise<void> {
        if (!this.currentAuthData || !this.pb.authStore.isValid) {
            throw new Error('Cannot refresh JWT: no valid session');
        }

        const userPublicKey = this.currentAuthData.userKp.getPublicKey();
        const authResponse = await this.requestNatsJwt(userPublicKey);

        if (authResponse.error || !authResponse.jwt) {
            throw new Error(`JWT refresh failed: ${authResponse.error || 'No JWT received'}`);
        }

        console.log('[NatsClient] JWT refreshed successfully, new expiry:', new Date(authResponse.expires_at * 1000));

        // Update stored authentication data
        this.currentAuthData.jwt = authResponse.jwt;
        this.currentAuthData.expiresAt = authResponse.expires_at * 1000;

        // Schedule next refresh
        const refreshInMs = this.currentAuthData.expiresAt - Date.now() - (30 * 60 * 1000);
        if (refreshInMs > 0) {
            this.scheduleJwtRefresh(refreshInMs);
        }
    }

    /**
     * Disconnect from NATS
     */
    async disconnect(): Promise<void> {
        // Clear JWT refresh timer
        if (this.jwtRefreshTimer) {
            clearTimeout(this.jwtRefreshTimer);
            this.jwtRefreshTimer = null;
        }

        if (this.savedMessagesSubscription) {
            try {
                this.savedMessagesSubscription.unsubscribe();
            } catch (err) {
                console.error('[NatsClient] Failed to cleanup saved messages subscription:', err);
            } finally {
                this.savedMessagesSubscription = null;
            }
        }

        if (this.nc) {
            try {
                await this.nc.drain();
                await this.nc.close();
                console.log('[NatsClient] Disconnected from NATS');
            } catch (error) {
                console.error('[NatsClient] Error during disconnect:', error);
            } finally {
                this.nc = null;
                this.subscriptions.clear();
                this.currentAuthData = null;
            }
        }
    }
}

// Export a singleton instance or factory function
export function createNatsClient(pocketbase: PocketBase, enableNkeysAuth: boolean = true): NatsClient {
    return new NatsClient(pocketbase, enableNkeysAuth);
}

// Export the class for direct usage
export default NatsClient;