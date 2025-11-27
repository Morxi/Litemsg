import { getMe, registerHomeland, updateAvatar as updateAvatarApi } from "@/lib/api";
import { clearKeys, getPrivateKey, getPublicKey, hasKeys, saveKeys } from "@/lib/crypto";
import { authenticateWithSignature, pb } from "@/lib/pocketbase";
import type { ReactNode } from "react";
import { createContext, useEffect, useState } from "react";

interface UserRegistrationRequired {
  required: boolean;
  publicKey: string | null;
  privateKey: string | null;
  storedNickname: string | null;
  serverError: string;
}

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
  userRegistrationRequired: UserRegistrationRequired;
  logout: () => void;
  refreshAuth: () => void;
  updateAvatar: (avatarUrl: string | null) => Promise<void>;
  registerUserWithConfirmation: (nickname: string, consent: boolean) => Promise<void>;
  dismissUserRegistration: () => void;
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
  const [userRegistrationRequired, setUserRegistrationRequired] = useState<UserRegistrationRequired>({
    required: false,
    publicKey: null,
    privateKey: null,
    storedNickname: null,
    serverError: ""
  });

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

        // Also authenticate with PocketBase for NATS compatibility
        const pubkeyValue = getPublicKey();
        if (pubkeyValue) {
          console.log('[CryptoAuthContext] Attempting PocketBase authentication with pubkey:', pubkeyValue.substring(0, 8) + '...');
          try {
            const pocketBaseAuthSuccess = await authenticateWithSignature(pubkeyValue);
            console.log('[CryptoAuthContext] PocketBase authentication result:', pocketBaseAuthSuccess);
            console.log('[CryptoAuthContext] PocketBase authStore.isValid after auth:', pb.authStore.isValid);
          } catch (pbError) {
            console.error('[CryptoAuthContext] PocketBase authentication failed:', pbError);
            // Don't fail the whole auth process if PocketBase auth fails
          }
        } else {
          console.warn('[CryptoAuthContext] No public key available for PocketBase authentication');
        }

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

        // Check if user not found - don't auto-register, require explicit user action
        if (normalizedError.includes("user not found")) {
          const pubkeyValue = getPublicKey();
          const privateKeyValue = getPrivateKey();

          // Store the error information for UI to handle user registration
          setUserRegistrationRequired({
            required: true,
            publicKey: pubkeyValue || null,
            privateKey: privateKeyValue || null,
            storedNickname: localStorage.getItem("chat_nickname")?.trim() || null,
            serverError: normalizedError
          });

          // Clear authentication state but keep keys for potential registration
          setIsAuthenticated(false);
          setIsGuest(false);
          setUserId(null);
          setNickname("");
          setIsAdmin(false);
          setAvatar(null);
          return;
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

  // Register user with explicit consent
  const registerUserWithConfirmation = async (nickname: string, consent: boolean) => {
    if (!consent) {
      throw new Error('User consent is required for registration');
    }

    if (!userRegistrationRequired.required || !userRegistrationRequired.publicKey || !userRegistrationRequired.privateKey) {
      throw new Error('Registration not required or missing keys');
    }

    try {
      setIsLoading(true);

      // Register the user with the provided nickname
      await registerHomeland(nickname.trim());

      // Get the user info
      const userInfo = await getMe();

      // Persist refreshed metadata
      saveKeys(userRegistrationRequired.publicKey, userRegistrationRequired.privateKey, {
        nickname: userInfo.nickname,
        userId: userInfo.id,
        isAdmin: userInfo.is_admin ?? false,
        avatar: userInfo.avatar ?? null,
        siteHost: userInfo.site_host,
      });

      // Update authentication state
      setIsAuthenticated(true);
      setIsGuest(false);
      setNickname(userInfo.nickname);
      setPublicKey(userRegistrationRequired.publicKey);
      setUserId(userInfo.id);
      setIsAdmin(userInfo.is_admin || false);
      setAvatar(userInfo.avatar || null);
      setHasLocalKeys(true);

      // Clear registration required state
      setUserRegistrationRequired({
        required: false,
        publicKey: null,
        privateKey: null,
        storedNickname: null,
        serverError: ""
      });

    } catch (error) {
      console.error('User registration failed:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  // Dismiss user registration prompt
  const dismissUserRegistration = () => {
    setUserRegistrationRequired({
      required: false,
      publicKey: null,
      privateKey: null,
      storedNickname: null,
      serverError: ""
    });

    // Clear keys since user declined registration
    clearKeys();
    setIsAuthenticated(false);
    setIsGuest(false);
    setUserId(null);
    setNickname("");
    setIsAdmin(false);
    setAvatar(null);
    setHasLocalKeys(false);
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
        userRegistrationRequired,
        logout,
        refreshAuth,
        updateAvatar,
        registerUserWithConfirmation,
        dismissUserRegistration,
      }}
    >
      {children}
    </CryptoAuthContext.Provider>
  );
}

export { CryptoAuthContext };

