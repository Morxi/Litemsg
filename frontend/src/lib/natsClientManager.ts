import { logger } from '@/lib/logger';
import PocketBase from 'pocketbase';
import { NatsClient } from './natsClient';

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
    private isInitializing = false; // Track initialization state
    private initPromise: Promise<void> | null = null; // Coalesce init calls
    private initializerRef = 'none'; // Track which component is initializing
    private cachedConnectedState = false; // Cache connection state to avoid frequent checks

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
    async initialize(config: NatsClientManagerConfig, initializerRef = 'unknown'): Promise<void> {
        console.log(`[NatsClientManager] initialize() called: initializerRef=${initializerRef}, isInitializing=${this.isInitializing}, currentInitializer=${this.initializerRef}, hasInitPromise=${!!this.initPromise}`);

        // If we're already initializing, wait for the existing init to complete
        if (this.initPromise) {
            console.log(`[NatsClientManager] Already initializing by ${this.initializerRef}, waiting for existing init...`);
            await this.initPromise;
            await this.addRef();
            return;
        }

        // If we're already connected and config is the same, just add ref
        if (this.client && this.config && this.config.pocketbase === config.pocketbase && this.isConnected()) {
            console.log(`[NatsClientManager] Already connected with same PocketBase (${initializerRef}), adding ref`);
            await this.addRef();
            return;
        }

        // Prioritize NatsInitializer over hook fallback
        if (this.initializerRef === 'NatsInitializer' && initializerRef !== 'NatsInitializer') {
            console.log(`[NatsClientManager] ${initializerRef} waiting for NatsInitializer to complete...`);
            // Wait for NatsInitializer to finish
            let attempts = 0;
            while (this.isInitializing && attempts < 100) { // 10 seconds max
                await new Promise(resolve => setTimeout(resolve, 100));
                attempts++;
            }

            if (this.isConnected()) {
                console.log(`[NatsClientManager] NatsInitializer completed, ${initializerRef} adding ref`);
                await this.addRef();
                return;
            }
        }

        // If we have a different config, disconnect first
        if (this.config && this.config.pocketbase !== config.pocketbase) {
            console.log(`[NatsClientManager] Different PocketBase instance (${initializerRef}), disconnecting first`);
            await this.disconnect();
        }

        // Create initialization promise to coalesce concurrent init calls
        this.initializerRef = initializerRef;
        this.initPromise = this.doInitialize(config);

        try {
            await this.initPromise;
        } finally {
            this.initPromise = null;
            if (this.initializerRef === initializerRef) {
                this.initializerRef = 'none';
            }
        }
    }

    private async doInitialize(config: NatsClientManagerConfig): Promise<void> {
        this.isInitializing = true;
        try {
            console.log(`[NatsClientManager] Creating new client and connection (${this.initializerRef})`);
            this.config = config;

            // Clear previous closed listener if any
            if (this.detachClosedListener) {
                try { this.detachClosedListener(); } catch { }
                this.detachClosedListener = null;
            }

            this.client = new NatsClient(config.pocketbase, config.enableNkeysAuth ?? true);

            if (!this.connectionPromise) {
                this.connectionPromise = this.connect();
            }

            await this.connectionPromise;
            await this.addRef();
        } finally {
            this.isInitializing = false;
        }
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
        // Return cached state for performance
        return this.cachedConnectedState;
    }

    /**
     * Update cached connection state (called internally)
     */
    private updateConnectionState(connected: boolean): void {
        if (this.cachedConnectedState !== connected) {
            this.cachedConnectedState = connected;
            this.notifyConnectionChange(connected);
        }
    }

    /**
     * Check actual connection state without cache (for debugging)
     */
    checkActualConnectionState(): boolean {
        return this.client?.isConnected() ?? false;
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

        // Only disconnect if no more references and not in development mode
        // In development, React Strict Mode can cause rapid mount/unmount cycles
        if (this.refCount === 0 && this.client) {
            // Add a small delay before disconnecting to handle rapid mount/unmount cycles
            setTimeout(async () => {
                if (this.refCount === 0 && this.client) {
                    logger.log('[NatsClientManager] Delayed disconnect triggered');
                    await this.disconnect();
                }
            }, 1000); // 1 second delay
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
                    this.updateConnectionState(false);
                });
            }

            this.updateConnectionState(true);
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
                        this.updateConnectionState(false);
                    });
                }
                this.updateConnectionState(true);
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
                this.updateConnectionState(false);
            }
        }
    }

    /**
     * Force reconnection (useful for authentication changes)
     */
    async forceReconnect(): Promise<void> {
        if (this.reconnectPromise) {
            console.log('[NatsClientManager] forceReconnect() already in progress, waiting...');
            return this.reconnectPromise;
        }

        console.log('[NatsClientManager] forceReconnect() called');
        this.reconnectPromise = (async () => {
            // Check if we need to reconnect at all
            if (!this.client || !this.config) {
                console.log('[NatsClientManager] No client or config, skipping force reconnect');
                return;
            }

            // If we're already connected, just refresh and return
            if (this.isConnected()) {
                console.log('[NatsClientManager] Already connected, skipping force reconnect');
                this.updateConnectionState(true);
                return;
            }

            console.log('[NatsClientManager] Force disconnecting before reconnect');
            if (this.client) {
                try {
                    await this.client.disconnect();
                } catch (error) {
                    logger.error('[NatsClientManager] Error during force disconnect:', error);
                }
            }

            this.connectionPromise = null;

            if (this.config && this.refCount > 0) {
                console.log('[NatsClientManager] Creating new client for reconnect');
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
     * Get connection state information (for debugging)
     */
    getConnectionState(): {
        hasClient: boolean;
        hasConfig: boolean;
        hasConnectionPromise: boolean;
        isConnected: boolean;
        refCount: number;
        hasReconnectPromise: boolean;
        isInitializing: boolean;
        hasInitPromise: boolean;
        initializerRef: string;
    } {
        return {
            hasClient: !!this.client,
            hasConfig: !!this.config,
            hasConnectionPromise: !!this.connectionPromise,
            isConnected: this.isConnected(),
            refCount: this.refCount,
            hasReconnectPromise: !!this.reconnectPromise,
            isInitializing: this.isInitializing,
            hasInitPromise: !!this.initPromise,
            initializerRef: this.initializerRef,
        };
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
