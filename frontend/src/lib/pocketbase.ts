import PocketBase from 'pocketbase';

// Determine PocketBase URL based on environment
// Priority: 
// 1. VITE_POCKETBASE_URL environment variable
// 2. Current window location (for deployed apps)
// 3. Fallback to localhost
const getPocketBaseUrl = (): string => {
    // Check for environment variable first
    if (import.meta.env.VITE_POCKETBASE_URL) {
        return import.meta.env.VITE_POCKETBASE_URL;
    }

    // If running in browser, use current origin (works for deployed apps and local dev)
    if (typeof window !== 'undefined' && window.location) {
        // Use the same protocol and host as the current page
        return `${window.location.protocol}//${window.location.host}`;
    }

    // Fallback for SSR or testing environments
    return 'http://127.0.0.1:8090';
};

const pbUrl = getPocketBaseUrl();

export const pb = new PocketBase(pbUrl);

