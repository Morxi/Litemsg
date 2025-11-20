import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

// Use web worker types
self: ServiceWorkerGlobalScope;
self = self || (typeof self === 'object' && self.constructor === ServiceWorkerGlobalScope ? self : new ServiceWorkerGlobalScope());
if (!self) {
    throw new Error('ServiceWorkerGlobalScope is not available');
}

// Self-destruct old caches
cleanupOutdatedCaches()

// Precache entries
precacheAndRoute(self.__WB_MANIFEST)

// Claim clients immediately
self.skipWaiting()
clientsClaim()

// Handle navigation requests (SPA support)
const handler = createHandlerBoundToURL('/index.html')
const navigationRoute = new NavigationRoute(handler, {
    denylist: [
        /^\/api\//,
        /^\/_\//,
    ],
})
registerRoute(navigationRoute)

// Handle Push Notifications
self.addEventListener('push', (event) => {
    let data = {
        title: 'New Message',
        body: 'You have a new message!',
        icon: '/vite.svg',
        url: '/',
    }

    if (event.data) {
        try {
            data = { ...data, ...event.data.json() }
        } catch (e) {
            data.body = event.data.text()
        }
    }

    event.waitUntil(
        self.registration.showNotification(data.title, {
            body: data.body,
            icon: data.icon,
            data: { url: data.url },
            vibrate: [200, 100, 200],
            requireInteraction: false,
        })
    )
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()

    if (event.notification.data && event.notification.data.url) {
        event.waitUntil(
            self.clients.matchAll({ type: 'window' }).then((clientList) => {
                // Try to focus existing window
                for (const client of clientList) {
                    if (client.url === event.notification.data.url && 'focus' in client) {
                        return client.focus()
                    }
                }
                // Open new window
                if (self.clients.openWindow) {
                    return self.clients.openWindow(event.notification.data.url)
                }
            })
        )
    }
})

