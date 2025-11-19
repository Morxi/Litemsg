import { clearKeys, getNickname, getPublicKey, getUserId, hasKeys } from "@/lib/crypto";
import { createContext, ReactNode, useContext, useEffect, useState } from "react";

interface CryptoAuthContextType {
  isAuthenticated: boolean;
  isGuest: boolean;
  nickname: string | null;
  publicKey: string | null;
  userId: string | null;
  isLoading: boolean;
  logout: () => void;
  refreshAuth: () => void;
}

const CryptoAuthContext = createContext<CryptoAuthContextType | undefined>(undefined);

export function CryptoAuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [nickname, setNickname] = useState<string | null>(null);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadAuth = () => {
    const hasAuth = hasKeys();
    // Check for guest mode (only nickname stored)
    const storedNickname = localStorage.getItem("chat_nickname");
    const isGuestMode = !hasAuth && !!storedNickname;

    setIsAuthenticated(hasAuth);
    setIsGuest(isGuestMode);
    
    if (hasAuth) {
      setNickname(getNickname());
      setPublicKey(getPublicKey());
      setUserId(getUserId());
    } else if (isGuestMode) {
      setNickname(storedNickname);
      setPublicKey(null);
      setUserId(null);
    } else {
      setNickname(null);
      setPublicKey(null);
      setUserId(null);
    }
  };

  useEffect(() => {
    loadAuth();
    setIsLoading(false);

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
    setNickname(null);
    setPublicKey(null);
    setUserId(null);
  };

  const refreshAuth = () => {
    loadAuth();
  };

  return (
    <CryptoAuthContext.Provider
      value={{
        isAuthenticated,
        isGuest,
        nickname,
        publicKey,
        userId,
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

