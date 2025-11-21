import { pb } from '@/lib/pocketbase';
import type { AuthModel } from 'pocketbase';
import { createContext, useEffect, useState, type ReactNode } from 'react';

interface AuthContextType {
    user: AuthModel | null;
    isLoading: boolean;
    logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<AuthModel | null>(pb.authStore.model);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        // Check initial auth state and subscribe to auth changes
        const unsubscribe = pb.authStore.onChange((_token, model) => {
            setUser(model);
            setIsLoading(false);
        });

        // Set initial state after a frame to avoid synchronous setState
        const frame = requestAnimationFrame(() => {
            setUser(pb.authStore.record as AuthModel);
            setIsLoading(false);
        });

        return () => {
            cancelAnimationFrame(frame);
            unsubscribe();
        };
    }, []);

    const logout = () => {
        pb.authStore.clear();
    };

    return (
        <AuthContext.Provider value={{ user, isLoading, logout }}>
            {children}
        </AuthContext.Provider>
    );
}

export { AuthContext };

