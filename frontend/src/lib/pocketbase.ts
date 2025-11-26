import PocketBase from 'pocketbase';
import { signMessage as actualSignMessage, getPrivateKey } from './crypto';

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

/**
 * Authenticate with PocketBase using ed25519 signature
 * This integrates with the custom Challenge-Response auth system
 */
export async function authenticateWithSignature(publicKey: string): Promise<boolean> {
    try {
        console.log('[PocketBase] Starting signature authentication...');

        // Step 1: Get challenge
        const challengeResponse = await fetch(`${pbUrl}/api/custom-auth/challenge`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                public_key: publicKey
            })
        });

        console.log('[PocketBase] Challenge response status:', challengeResponse.status);

        if (!challengeResponse.ok) {
            const errorText = await challengeResponse.text();
            console.error('[PocketBase] Challenge response error:', errorText);
            throw new Error(`Failed to get challenge: ${challengeResponse.statusText} - ${errorText}`);
        }

        const { challenge } = await challengeResponse.json();
        console.log('[PocketBase] Got challenge:', challenge);

        // Step 2: Sign the challenge
        const signature = await signMessage(challenge);
        console.log('[PocketBase] Generated signature, length:', signature.length);

        // Step 3: Submit signature for verification
        const loginResponse = await fetch(`${pbUrl}/api/custom-auth/login`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                public_key: publicKey,
                signature: signature,
                challenge: challenge
            })
        });

        console.log('[PocketBase] Login response status:', loginResponse.status);

        if (!loginResponse.ok) {
            const errorText = await loginResponse.text();
            console.error('[PocketBase] Login response error:', errorText);
            throw new Error(`Login failed: ${loginResponse.statusText} - ${errorText}`);
        }

        const authResult = await loginResponse.json();
        console.log('[PocketBase] Authentication successful:', authResult);

        // Step 4: Create a dummy auth record for PocketBase SDK compatibility
        // We'll use the user data from our custom auth to create a compatible session
        if (authResult.success && authResult.user) {
            // Create a mock record object that PocketBase SDK expects
            // The structure needs to match what PocketBase expects for auth records
            const mockRecord = {
                id: authResult.user.id,
                collectionId: '_pb_users_auth_', // This is the standard users collection ID
                collectionName: 'users',
                email: `${authResult.user.nickname}@${authResult.user.site_host || 'localhost'}`, // Email is required by PocketBase
                verified: true,
                // Copy user data with field names that PocketBase expects
                nickname: authResult.user.nickname,
                public_key: authResult.user.public_key,
                site_host: authResult.user.site_host,
                is_admin: authResult.user.is_admin || false,
                avatar: authResult.user.avatar || '',
                created: authResult.user.created,
                updated: authResult.user.updated,
            };

            // Generate a simple token (in production, this should be a proper JWT)
            const token = `custom_auth_${authResult.user.id}_${Date.now()}`;

            // Save to authStore to make pb.authStore.isValid return true
            pb.authStore.save(token, mockRecord);

            console.log('[PocketBase] Auth store updated, isValid:', pb.authStore.isValid);
            console.log('[PocketBase] Auth store model:', pb.authStore.model);
            return true;
        }

        console.error('[PocketBase] Authentication result not successful:', authResult);
        return false;
    } catch (error) {
        console.error('[PocketBase] Authentication failed:', error);
        return false;
    }
}

/**
 * Simple Ed25519 signing function
 * This should match the implementation used in your existing crypto system
 */
async function signMessage(message: string): Promise<string> {
    // Import your actual signing function from your crypto module

    // Get private key from storage
    const privKey = getPrivateKey();
    if (!privKey) {
        throw new Error('Private key not available');
    }

    // Use your actual signing function
    return actualSignMessage(message, privKey);
}

