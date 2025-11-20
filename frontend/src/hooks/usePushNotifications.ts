import { apiRequest } from '@/lib/api';
import { useCallback, useEffect, useState } from 'react';

const urlBase64ToUint8Array = (base64String: string) => {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding)
        .replace(/-/g, '+')
        .replace(/_/g, '/');

    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);

    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
};

interface SubscriptionKeys {
    p256dh: string;
    auth: string;
}

interface PushSubscriptionJSON {
    endpoint: string;
    keys: SubscriptionKeys;
}

export function usePushNotifications() {
    const [subscribedChannels, setSubscribedChannels] = useState<Set<string>>(new Set());
    const [isLoading, setIsLoading] = useState(false);
    const [subscription, setSubscription] = useState<PushSubscription | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Check if browser supports notifications
    const isSupported = 'serviceWorker' in navigator && 'PushManager' in window;

    // Fetch subscriptions from backend
    const fetchSubscriptions = useCallback(async (sub: PushSubscription) => {
        try {
            const res = await apiRequest<{ channels: string[] }>({
                method: 'POST',
                path: '/push/subscriptions',
                body: { endpoint: sub.endpoint },
                requiresAuth: false
            });
            setSubscribedChannels(new Set(res.channels));
        } catch (err) {
            console.error('Failed to fetch subscriptions:', err);
        }
    }, []);

    // Check current subscription status
    useEffect(() => {
        if (!isSupported) return;

        navigator.serviceWorker.ready.then(registration => {
            registration.pushManager.getSubscription().then(sub => {
                if (sub) {
                    setSubscription(sub);
                    fetchSubscriptions(sub);
                }
            });
        });
    }, [isSupported, fetchSubscriptions]);

    const subscribe = useCallback(async (channelId: string) => {
        if (!isSupported || !channelId) return;
        setIsLoading(true);
        setError(null);

        try {
            let sub = subscription;

            if (!sub) {
                // 1. Get VAPID Public Key
                const vapidRes = await apiRequest<{ publicKey: string }>({
                    method: 'GET',
                    path: '/push/vapid-public-key',
                    requiresAuth: false
                });
                const vapidKey = vapidRes.publicKey;

                // 2. Request Notification Permission
                const permission = await Notification.requestPermission();
                if (permission !== 'granted') {
                    throw new Error('Notification permission denied');
                }

                // 3. Subscribe with PushManager
                const registration = await navigator.serviceWorker.ready;
                sub = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(vapidKey)
                });
                setSubscription(sub);
            }

            // 4. Send subscription to backend
            const jsonSub = sub.toJSON() as unknown as PushSubscriptionJSON;
            const keys = jsonSub.keys;

            await apiRequest({
                method: 'POST',
                path: '/push/subscribe',
                body: {
                    endpoint: sub.endpoint,
                    keys: {
                        p256dh: keys?.p256dh,
                        auth: keys?.auth
                    },
                    channel: channelId
                },
                requiresAuth: false
            });

            setSubscribedChannels(prev => {
                const next = new Set(prev);
                next.add(channelId);
                return next;
            });
        } catch (err: unknown) {
            console.error('Failed to subscribe:', err);
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setIsLoading(false);
        }
    }, [isSupported, subscription]);

    const unsubscribe = useCallback(async (channelId: string) => {
        if (!subscription || !channelId) return;
        setIsLoading(true);

        try {
            // 1. Unsubscribe from backend for this channel
            await apiRequest({
                method: 'POST',
                path: '/push/unsubscribe',
                body: {
                    endpoint: subscription.endpoint,
                    channel: channelId
                },
                requiresAuth: false
            });

            setSubscribedChannels(prev => {
                const next = new Set(prev);
                next.delete(channelId);
                return next;
            });
        } catch (err: unknown) {
            console.error('Failed to unsubscribe:', err);
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setIsLoading(false);
        }
    }, [subscription]);

    const isSubscribedTo = useCallback((channelId: string) => {
        return subscribedChannels.has(channelId);
    }, [subscribedChannels]);

    return {
        isSupported,
        subscribedChannels,
        isSubscribedTo,
        isLoading,
        subscribe,
        unsubscribe,
        error
    };
}
