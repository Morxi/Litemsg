import { clearKeys, getPublicKey, hasKeys } from "@/lib/crypto";
import { getMe } from "@/lib/api";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

interface CryptoAuthContextType {
  isAuthenticated: boolean;
  isGuest: boolean;
  isAdmin: boolean;
  nickname: string | null;
  publicKey: string | null;
  userId: string | null;
  avatar: string | null;
  isLoading: boolean;
  logout: () => void;
  refreshAuth: () => void;
}

const CryptoAuthContext = createContext<CryptoAuthContextType | undefined>(undefined);

export function CryptoAuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [nickname, setNickname] = useState<string | null>(null);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadAuth = async () => {
    const hasAuth = hasKeys();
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
      } catch (error) {
        console.error("Failed to fetch user info:", error);
        // If API call fails, clear keys and logout
        clearKeys();
        setIsAuthenticated(false);
        setIsGuest(false);
        setIsAdmin(false);
        setNickname(null);
        setPublicKey(null);
        setUserId(null);
        setAvatar(null);
      }
    } else if (isGuestMode) {
      setIsAuthenticated(false);
      setIsGuest(true);
      setNickname(storedNickname);
      setPublicKey(null);
      setUserId(null);
      setIsAdmin(false);
      setAvatar(null);
    } else {
      setIsAuthenticated(false);
      setIsGuest(false);
      setNickname(null);
      setPublicKey(null);
      setUserId(null);
      setIsAdmin(false);
      setAvatar(null);
    }
  };

  useEffect(() => {
    loadAuth().finally(() => setIsLoading(false));

    // Listen for storage changes (for multi-tab support)
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key?.startsWith('chat_')) {
        loadAuth();
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const logout = () => {
    clearKeys();
    localStorage.removeItem("chat_nickname"); // Clear guest nickname too
    setIsAuthenticated(false);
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

  return (
    <CryptoAuthContext.Provider
      value={{
        isAuthenticated,
        isGuest,
        isAdmin,
        nickname,
        publicKey,
        userId,
        avatar,
        isLoading,
        logout,
        refreshAuth,
      }}
    >
      {children}
    </CryptoAuthContext.Provider>
  );
}

export function useCryptoAuth() {
  const context = useContext(CryptoAuthContext);
  if (context === undefined) {
    throw new Error("useCryptoAuth must be used within a CryptoAuthProvider");
  }
  return context;
}

