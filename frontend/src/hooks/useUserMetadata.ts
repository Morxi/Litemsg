import { useState, useCallback, useRef } from 'react';
import { getUserByPubkey } from '@/lib/api';

export interface UserMetadata {
  id: string;
  nickname: string;
  pubkey: string;
  is_admin: boolean;
  avatar?: string;
  created: string;
}

interface CacheEntry {
  data: UserMetadata;
  timestamp: number;
}

const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

export function useUserMetadata() {
  const [cache, setCache] = useState<Map<string, CacheEntry>>(new Map());
  const fetchingRef = useRef<Set<string>>(new Set());

  const getUserMetadata = useCallback(async (pubkey: string): Promise<UserMetadata | null> => {
    if (!pubkey) return null;

    // Check cache
    const cached = cache.get(pubkey);
    if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
      return cached.data;
    }

    // Prevent duplicate fetches
    if (fetchingRef.current.has(pubkey)) {
      // Wait for ongoing fetch
      return new Promise((resolve) => {
        const checkInterval = setInterval(() => {
          const entry = cache.get(pubkey);
          if (entry) {
            clearInterval(checkInterval);
            resolve(entry.data);
          }
        }, 100);
        
        // Timeout after 5 seconds
        setTimeout(() => {
          clearInterval(checkInterval);
          resolve(null);
        }, 5000);
      });
    }

    // Fetch from API
    fetchingRef.current.add(pubkey);
    
    try {
      const userData = await getUserByPubkey(pubkey);
      const entry: CacheEntry = {
        data: userData,
        timestamp: Date.now(),
      };
      
      setCache(prev => new Map(prev).set(pubkey, entry));
      fetchingRef.current.delete(pubkey);
      
      return userData;
    } catch (error) {
      console.error(`Failed to fetch user metadata for ${pubkey.substring(0, 8)}...`, error);
      fetchingRef.current.delete(pubkey);
      return null;
    }
  }, [cache]);

  const prefetchUsers = useCallback((pubkeys: string[]) => {
    pubkeys.forEach(pubkey => {
      if (pubkey && !cache.has(pubkey) && !fetchingRef.current.has(pubkey)) {
        getUserMetadata(pubkey);
      }
    });
  }, [cache, getUserMetadata]);

  const clearCache = useCallback(() => {
    setCache(new Map());
    fetchingRef.current.clear();
  }, []);

  return {
    getUserMetadata,
    prefetchUsers,
    clearCache,
    cache,
  };
}

