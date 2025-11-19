import { pb } from '@/lib/pocketbase';
import type { AuthModel } from 'pocketbase';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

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
        // Check initial auth state
        setUser(pb.authStore.model);
        setIsLoading(false);

        // Subscribe to auth changes
        const unsubscribe = pb.authStore.onChange((_token, model) => {
            setUser(model);
        });

        return () => {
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

export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}

