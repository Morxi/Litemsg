import { logger } from '@/lib/logger';
import { NatsClient } from './natsClient';
import PocketBase from 'pocketbase';

interface NatsClientManagerConfig {
    pocketbase: PocketBase;
    enableNkeysAuth?: boolean;
}

class NatsClientManager {
    private static instance: NatsClientManager | null = null;
    private client: NatsClient | null = null;
    private config: NatsClientManagerConfig | null = null;
    private connectionPromise: Promise<void> | null = null;
    private reconnectPromise: Promise<void> | null = null; // coalesce concurrent forceReconnect calls
    private refCount = 0;
    private readonly MAX_RECONNECT_ATTEMPTS = 5;
    private readonly RECONNECT_DELAY = 2000;
    private connectionListeners: Set<(connected: boolean) => void> = new Set();
    private detachClosedListener: (() => void) | null = null;

    private constructor() {}

    static getInstance(): NatsClientManager {
        if (!NatsClientManager.instance) {
            NatsClientManager.instance = new NatsClientManager();
        }
        return NatsClientManager.instance;
    }

    /**
     * Initialize the NATS client with configuration
     */
    async initialize(config: NatsClientManagerConfig): Promise<void> {
        console.log(`[NatsClientManager] initialize() called: this.config=${!!this.config}, this.client=${!!this.client}, this.connectionPromise=${!!this.connectionPromise}`);

        if (this.config && this.config.pocketbase === config.pocketbase) {
            console.log('[NatsClientManager] Already initialized with same PocketBase, adding ref');
            // Already initialized with the same PocketBase instance
            await this.addRef();
            return;
        }

        console.log('[NatsClientManager] Creating new client and connection');
        this.config = config;
        // Clear previous closed listener if any
        if (this.detachClosedListener) {
            try { this.detachClosedListener(); } catch {}
            this.detachClosedListener = null;
        }

        this.client = new NatsClient(config.pocketbase, config.enableNkeysAuth ?? true);

        if (!this.connectionPromise) {
            this.connectionPromise = this.connect();
        }

        await this.connectionPromise;
        await this.addRef();
    }

    /**
     * Get the current NATS client instance
     */
    getClient(): NatsClient | null {
        return this.client;
    }

    /**
     * Check if connected to NATS
     */
    isConnected(): boolean {
        const hasClient = !!this.client;
        const clientConnected = this.client?.isConnected() ?? false;
        console.log(`[NatsClientManager] isConnected check: hasClient=${hasClient}, clientConnected=${clientConnected}`);
        return clientConnected;
    }

    /**
     * Add a reference to the client (for component usage tracking)
     */
    async addRef(): Promise<void> {
        this.refCount++;
        logger.log(`[NatsClientManager] Reference added: ${this.refCount}`);

        // If we have a client but not connected, and no in-flight connect/reconnect, start a reconnect
        if (this.client && !this.isConnected() && !this.connectionPromise && !this.reconnectPromise) {
            this.connectionPromise = this.reconnect();
        }
    }

    /**
     * Remove a reference (when component unmounts)
     */
    async removeRef(): Promise<void> {
        this.refCount = Math.max(0, this.refCount - 1);
        logger.log(`[NatsClientManager] Reference removed: ${this.refCount}`);

        // Only disconnect if no more references
        if (this.refCount === 0 && this.client) {
            await this.disconnect();
        }
    }

    /**
     * Connect to NATS
     */
    private async connect(): Promise<void> {
        // Take a snapshot of the current client to avoid race conditions
        const client = this.client;
        console.log(`[NatsClientManager] connect() called: this.client=${!!client}`);
        if (!client) {
            throw new Error('NATS client not initialized');
        }

        try {
            // Connect using the snapshot to ensure we operate on the intended instance
            await client.connect();
            logger.log('[NatsClientManager] Connected to NATS successfully');
            // Avoid dereferencing this.client here since it may have been nulled by a concurrent disconnect
            // Use the snapshot for safe logging only
            const connected = typeof client.isConnected === 'function' ? client.isConnected() : false;
            console.log(`[NatsClientManager] connect() success: snapshotClient=${!!client}, client.isConnected=${connected}`);

            // Attach close listener for this client to propagate disconnect events
            if (typeof client.addClosedListener === 'function') {
                this.detachClosedListener = client.addClosedListener(() => {
                    this.notifyConnectionChange(false);
                });
            }

            this.notifyConnectionChange(true);
        } catch (error) {
            logger.error('[NatsClientManager] Failed to connect to NATS:', error);
            this.connectionPromise = null;
            throw error;
        }
    }

    /**
     * Reconnect to NATS
     */
    private async reconnect(): Promise<void> {
        if (!this.client) {
            throw new Error('NATS client not initialized');
        }
        const client = this.client; // snapshot to avoid races

        let attempts = 0;
        while (attempts < this.MAX_RECONNECT_ATTEMPTS) {
            attempts++;
            try {
                logger.log(`[NatsClientManager] Reconnection attempt ${attempts}/${this.MAX_RECONNECT_ATTEMPTS}`);
                await client.connect();
                logger.log('[NatsClientManager] Reconnected to NATS successfully');
                if (typeof client.addClosedListener === 'function') {
                    // Re-attach close listener to snapshot
                    if (this.detachClosedListener) { try { this.detachClosedListener(); } catch {} }
                    this.detachClosedListener = client.addClosedListener(() => {
                        this.notifyConnectionChange(false);
                    });
                }
                this.notifyConnectionChange(true);
                return;
            } catch (error) {
                logger.error(`[NatsClientManager] Reconnection attempt ${attempts} failed:`, error);
                if (attempts >= this.MAX_RECONNECT_ATTEMPTS) {
                    throw error;
                }
                await new Promise(resolve => setTimeout(resolve, this.RECONNECT_DELAY * attempts));
            }
        }
        throw new Error('Failed to reconnect after maximum attempts');
    }

    /**
     * Disconnect from NATS
     */
    private async disconnect(): Promise<void> {
        console.log(`[NatsClientManager] disconnect() called: this.client=${!!this.client}`);
        if (this.client) {
            try {
                await this.client.disconnect();
                logger.log('[NatsClientManager] Disconnected from NATS');
            } catch (error) {
                logger.error('[NatsClientManager] Error during disconnect:', error);
            } finally {
                console.log(`[NatsClientManager] disconnect() setting client to null`);
                if (this.detachClosedListener) {
                    try { this.detachClosedListener(); } catch {}
                    this.detachClosedListener = null;
                }
                this.client = null;
                this.config = null;
                this.connectionPromise = null;
                this.notifyConnectionChange(false);
            }
        }
    }

    /**
     * Force reconnection (useful for authentication changes)
     */
    async forceReconnect(): Promise<void> {
        if (this.reconnectPromise) {
            return this.reconnectPromise;
        }

        this.reconnectPromise = (async () => {
            if (this.client) {
                try {
                    await this.client.disconnect();
                } catch (error) {
                    logger.error('[NatsClientManager] Error during force disconnect:', error);
                }
            }

            this.connectionPromise = null;

            if (this.config && this.refCount > 0) {
                // Detach previous closed listener
                if (this.detachClosedListener) { try { this.detachClosedListener(); } catch {} }
                this.client = new NatsClient(this.config.pocketbase, this.config.enableNkeysAuth ?? true);
                this.connectionPromise = this.connect();
                await this.connectionPromise;
            }
        })();

        try {
            await this.reconnectPromise;
        } finally {
            this.reconnectPromise = null;
        }
    }

    /**
     * Subscribe to connection changes
     */
    addConnectionListener(cb: (connected: boolean) => void): () => void {
        this.connectionListeners.add(cb);
        return () => {
            this.connectionListeners.delete(cb);
        };
    }

    private notifyConnectionChange(connected: boolean): void {
        for (const cb of this.connectionListeners) {
            try { cb(connected); } catch (e) { logger.error('[NatsClientManager] connection listener error:', e); }
        }
    }

    /**
     * Get reference count (for debugging)
     */
    getRefCount(): number {
        return this.refCount;
    }

    /**
     * Cleanup and reset the singleton (useful for testing)
     */
    static reset(): void {
        const instance = NatsClientManager.getInstance();
        if (instance.client) {
            instance.disconnect().catch(error => {
                logger.error('[NatsClientManager] Error during reset cleanup:', error);
            });
        }
        NatsClientManager.instance = null;
    }
}

export default NatsClientManager;
