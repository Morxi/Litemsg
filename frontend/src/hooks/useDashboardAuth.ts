import { useCallback } from 'react';
import { useCryptoAuth } from './use-crypto-auth';
import { useDashboardStore } from '@/store/dashboardStore';

export function useDashboardAuth() {
    const {
        isAuthenticated,
        isGuest,
        isAdmin,
        nickname,
        userId,
        publicKey,
        avatar,
        isLoading,
        logout,
        hasLocalKeys,
        refreshAuth,
        updateAvatar
    } = useCryptoAuth();

    const {
        showPrivateKey,
        setShowPrivateKey,
        copySuccess,
        setCopySuccess,
        isSettingsOpen,
        setIsSettingsOpen,
        isExportKeyOpen,
        setIsExportKeyOpen
    } = useDashboardStore();

    const showRegisterDialog = !isAuthenticated && !isGuest;

    const handleCopyPrivateKey = useCallback(async () => {
        try {
            if (!publicKey) return;

            const privateKey = await import('@/lib/crypto').then(m => m.getPrivateKey());
            if (privateKey) {
                await navigator.clipboard.writeText(privateKey);
                setCopySuccess(true);
                setTimeout(() => setCopySuccess(false), 2000);
            }
        } catch (error) {
            console.error('Failed to copy private key:', error);
        }
    }, [publicKey, setCopySuccess]);

    const handleDownloadPrivateKey = useCallback(async () => {
        try {
            if (!publicKey) return;

            const privateKey = await import('@/lib/crypto').then(m => m.getPrivateKey());
            if (privateKey) {
                const blob = new Blob([privateKey], { type: 'text/plain' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `private-key-${publicKey.slice(0, 8)}.txt`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            }
        } catch (error) {
            console.error('Failed to download private key:', error);
        }
    }, [publicKey]);

    return {
        // Authentication state
        isAuthenticated,
        isGuest,
        isAdmin,
        nickname,
        userId,
        publicKey,
        avatar,
        isLoading,
        hasLocalKeys,
        showRegisterDialog,

        // Authentication actions
        logout,
        refreshAuth,
        updateAvatar,

        // UI state for auth-related modals
        showPrivateKey,
        setShowPrivateKey,
        isSettingsOpen,
        setIsSettingsOpen,
        isExportKeyOpen,
        setIsExportKeyOpen,
        copySuccess,

        // Private key handlers
        handleCopyPrivateKey,
        handleDownloadPrivateKey
    };
}