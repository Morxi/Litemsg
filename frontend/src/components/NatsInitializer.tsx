import { useEffect } from 'react';
import { pb } from '@/lib/pocketbase';
import NatsClientManager from '@/lib/natsClientManager';
import { logger } from '@/lib/logger';

/**
 * Initializes the global NATS connection once at app startup.
 * Holds a reference for the entire app lifetime so components can safely
 * consume the shared singleton without racing initialization.
 */
export default function NatsInitializer() {
  useEffect(() => {
    const manager = NatsClientManager.getInstance();
    let cancelled = false;
    let detachAuthHandler: (() => void) | null = null;

    (async () => {
      try {
        await manager.initialize({ pocketbase: pb, enableNkeysAuth: true }, 'NatsInitializer');
        if (!cancelled) logger.log('[NatsInitializer] NATS initialized');
        logger.log('[NatsInitializer] After init, isConnected=', manager.isConnected());
      } catch (err) {
        if (!cancelled) {
          logger.error('[NatsInitializer] Failed to initialize NATS:', err);
        }
      }

      // Attach PocketBase auth change handler to force reconnect when auth changes
      try {
        const handler = async () => {
          try {
            // Only reconnect if we have a valid auth state and are not already connected
            if (pb.authStore.isValid && !manager.isConnected()) {
              logger.log('[NatsInitializer] PocketBase auth valid but NATS not connected -> reconnecting');
              await manager.forceReconnect();
              logger.log('[NatsInitializer] After forceReconnect, isConnected=', manager.isConnected());
            } else if (!pb.authStore.isValid) {
              logger.log('[NatsInitializer] PocketBase auth invalid, not reconnecting NATS');
            } else {
              logger.log('[NatsInitializer] PocketBase auth changed but NATS already connected, skipping reconnect');
            }
          } catch (e) {
            logger.error('[NatsInitializer] Force reconnect failed:', e);
          }
        };
        // onChange(cb, fireImmediately?) returns unsubscribe function in PB SDK
        const unsubscribe = pb.authStore.onChange(handler, false); // Don't fire immediately
        if (typeof unsubscribe === 'function') {
          detachAuthHandler = unsubscribe;
        } else {
          // Fallback: keep no-op detach
          detachAuthHandler = null;
        }
      } catch (e) {
        logger.warn('[NatsInitializer] Could not attach PocketBase auth change handler:', e);
      }

      // Expose manager for dev debugging
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (globalThis as any).natsManager = manager;
      } catch {}
    })();

    return () => {
      cancelled = true;
      try { detachAuthHandler && detachAuthHandler(); } catch {}
      // Release our app-level ref on unmount (unlikely in production)
      manager.removeRef().catch(err => {
        logger.error('[NatsInitializer] Error releasing reference:', err);
      });
    };
  }, []);

  return null;
}
