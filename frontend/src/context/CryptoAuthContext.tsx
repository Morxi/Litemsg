import { getMe, registerHomeland, updateAvatar as updateAvatarApi } from "@/lib/api";
import { clearKeys, getPrivateKey, getPublicKey, hasKeys, saveKeys } from "@/lib/crypto";
import type { ReactNode } from "react";
import { createContext, useEffect, useState } from "react";

interface CryptoAuthContextType {
  isAuthenticated: boolean;
  isGuest: boolean;
  isAdmin: boolean;
  nickname: string | null;
  publicKey: string | null;
  userId: string | null;
  avatar: string | null;
  isLoading: boolean;
  hasLocalKeys: boolean;
  logout: () => void;
  refreshAuth: () => void;
  updateAvatar: (avatarUrl: string | null) => Promise<void>;
}

const CryptoAuthContext = createContext<CryptoAuthContextType | undefined>(undefined);

export function CryptoAuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [hasLocalKeys, setHasLocalKeys] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [nickname, setNickname] = useState<string | null>(null);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadAuth = async () => {
    const hasAuth = hasKeys();
    setHasLocalKeys(hasAuth);
    // Check for guest mode (only nickname stored)
    const storedNickname = localStorage.getItem("chat_nickname");
    const isGuestMode = !hasAuth && !!storedNickname;

    if (hasAuth) {
      // Fetch user info from backend
      try {
        const userInfo = await getMe();
        setIsAuthenticated(true);
        setIsGuest(false);
        setNickname(userInfo.nickname);
        setPublicKey(getPublicKey());
        setUserId(userInfo.id);
        setIsAdmin(userInfo.is_admin || false);
        setAvatar(userInfo.avatar || null);
      } catch (error: unknown) {
        console.error("Failed to fetch user info:", error);
        // If API call fails with auth error, clear keys and logout
        // For other errors (network, server), keep keys but don't authenticate
        const errorMessage = error instanceof Error ? error.message : String(error);
        const normalizedError = errorMessage.toLowerCase();

        // Attempt to auto-register this pubkey on the current server if the user record is missing
        if (normalizedError.includes("user not found")) {
          const pubkeyValue = getPublicKey();
          const privateKeyValue = getPrivateKey();
          const storedNickname = localStorage.getItem("chat_nickname")?.trim();
          const fallbackNickname = storedNickname && storedNickname.length > 0
            ? storedNickname
            : (pubkeyValue ? `user-${pubkeyValue.substring(0, 8)}` : null);

          if (pubkeyValue && privateKeyValue && fallbackNickname) {
            try {
              await registerHomeland(fallbackNickname);
              const userInfo = await getMe();

              // Persist refreshed metadata for exports and future sessions
              saveKeys(pubkeyValue, privateKeyValue, {
                nickname: userInfo.nickname,
                userId: userInfo.id,
                isAdmin: userInfo.is_admin ?? false,
                avatar: userInfo.avatar ?? null,
                siteHost: userInfo.site_host,
              });

              setIsAuthenticated(true);
              setIsGuest(false);
              setNickname(userInfo.nickname);
              setPublicKey(pubkeyValue);
              setUserId(userInfo.id);
              setIsAdmin(userInfo.is_admin || false);
              setAvatar(userInfo.avatar || null);
              setHasLocalKeys(true);
              return;
            } catch (registerError) {
              console.error("Automatic homeland registration failed:", registerError);
            }
          }
        }

        if (errorMessage.includes("401") || errorMessage.includes("Not authenticated") || errorMessage.includes("User not found")) {
          clearKeys();
        }

        setIsAuthenticated(false);
        setIsGuest(false);
        setIsAdmin(false);
        setNickname(null);
        setPublicKey(null);
        setUserId(null);
        setAvatar(null);
        setHasLocalKeys(false);
      }
    } else if (isGuestMode) {
      setIsAuthenticated(false);
      setIsGuest(true);
      setNickname(storedNickname);
      setPublicKey(null);
      setUserId(null);
      setIsAdmin(false);
      setAvatar(null);
      setHasLocalKeys(false);
    } else {
      setIsAuthenticated(false);
      setIsGuest(false);
      setNickname(null);
      setPublicKey(null);
      setUserId(null);
      setIsAdmin(false);
      setAvatar(null);
      setHasLocalKeys(false);
    }
  };

  useEffect(() => {
    // Load auth asynchronously to avoid synchronous setState
    const timeoutId = setTimeout(() => {
      loadAuth().finally(() => setIsLoading(false));
    }, 0);

    // Listen for storage changes (for multi-tab support)
    const handleStorageChange = (e: StorageEvent) => {
      // e.key is null when localStorage.clear() is called
      if (e.key === null || e.key?.startsWith('chat_')) {
        // Use setTimeout to avoid synchronous setState in event handler
        setTimeout(loadAuth, 0);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const logout = () => {
    clearKeys();
    localStorage.removeItem("chat_nickname"); // Clear guest nickname too
    setIsAuthenticated(false);
    setHasLocalKeys(false);
    setIsGuest(false);
    setIsAdmin(false);
    setNickname(null);
    setPublicKey(null);
    setUserId(null);
    setAvatar(null);
  };

  const refreshAuth = () => {
    loadAuth();
  };

  const updateAvatar = async (avatarUrl: string | null) => {
    try {
      const response = await updateAvatarApi(avatarUrl);
      setAvatar(response.avatar || null);
    } catch (error) {
      console.error("Failed to update avatar:", error);
      throw (error instanceof Error ? error : new Error(String(error)));
    }
  };

  return (
    <CryptoAuthContext.Provider
      value={{
        isAuthenticated,
        hasLocalKeys,
        isGuest,
        isAdmin,
        nickname,
        publicKey,
        userId,
        avatar,
        isLoading,
        logout,
        refreshAuth,
        updateAvatar,
      }}
    >
      {children}
    </CryptoAuthContext.Provider>
  );
}

export { CryptoAuthContext }
