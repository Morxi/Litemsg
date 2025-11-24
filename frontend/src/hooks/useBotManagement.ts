import { useCallback, useState } from 'react';
import { useDashboardStore } from '@/store/dashboardStore';
import type { Channel } from '@/hooks/useNatsClient';


export function useBotManagement() {
    const {
        bots,
        setBots,
        botManageChannel,
        setBotManageChannel,
        newBotName,
        setNewBotName,
        newBotDescription,
        setNewBotDescription,
        botError,
        setBotError,
        botDialogOpen,
        setBotDialogOpen,
        createBotDialogOpen,
        setCreateBotDialogOpen
    } = useDashboardStore();

    const [isLoading, setIsLoading] = useState(false);

    // Fetch bots for a channel
    const fetchBots = useCallback(async (channelId: string) => {
        setIsLoading(true);
        try {
            const response = await fetch(`/api/channels/${channelId}/bots`);
            if (response.ok) {
                const data = await response.json();
                setBots(data);
                setBotError('');
            } else {
                const error = await response.json();
                setBotError(error.message || 'Failed to fetch bots');
            }
        } catch (err) {
            console.error('Failed to fetch bots:', err);
            setBotError('Failed to fetch bots');
        } finally {
            setIsLoading(false);
        }
    }, [setBots, setBotError]);

    // Open bot management dialog
    const openBotDialog = useCallback(async (channel: Channel) => {
        setBotManageChannel(channel);
        setBotDialogOpen(true);
        setBotError('');
        await fetchBots(channel.id);
    }, [setBotManageChannel, setBotDialogOpen, setBotError, fetchBots]);

    // Close bot management dialog
    const closeBotDialog = useCallback(() => {
        setBotDialogOpen(false);
        setBotManageChannel(null);
        setBots([]);
        setBotError('');
    }, [setBotDialogOpen, setBotManageChannel, setBots, setBotError]);

    // Open create bot dialog
    const openCreateBotDialog = useCallback(() => {
        setCreateBotDialogOpen(true);
        setNewBotName('');
        setNewBotDescription('');
        setBotError('');
    }, [setCreateBotDialogOpen, setNewBotName, setNewBotDescription, setBotError]);

    // Close create bot dialog
    const closeCreateBotDialog = useCallback(() => {
        setCreateBotDialogOpen(false);
        setNewBotName('');
        setNewBotDescription('');
        setBotError('');
    }, [setCreateBotDialogOpen, setNewBotName, setNewBotDescription, setBotError]);

    // Create new bot
    const handleCreateBot = useCallback(async () => {
        if (!newBotName.trim() || !botManageChannel) {
            setBotError('Bot name is required');
            return;
        }

        setIsLoading(true);
        try {
            const response = await fetch(`/api/channels/${botManageChannel.id}/bots`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: newBotName.trim(),
                    description: newBotDescription.trim()
                }),
            });

            if (response.ok) {
                // Clear form and close dialog
                setNewBotName('');
                setNewBotDescription('');
                closeCreateBotDialog();
                await fetchBots(botManageChannel.id);
                setBotError('');
            } else {
                const error = await response.json();
                setBotError(error.message || 'Failed to create bot');
            }
        } catch (err) {
            console.error('Failed to create bot:', err);
            setBotError('Failed to create bot');
        } finally {
            setIsLoading(false);
        }
    }, [
        newBotName,
        newBotDescription,
        botManageChannel,
        fetchBots,
        setNewBotName,
        setNewBotDescription,
        closeCreateBotDialog,
        setBotError
    ]);

    // Delete bot
    const handleDeleteBot = useCallback(async (botId: string) => {
        if (!botManageChannel) return;

        setIsLoading(true);
        try {
            const response = await fetch(`/api/bots/${botId}`, {
                method: 'DELETE',
            });

            if (response.ok) {
                await fetchBots(botManageChannel.id);
                setBotError('');
            } else {
                const error = await response.json();
                setBotError(error.message || 'Failed to delete bot');
            }
        } catch (err) {
            console.error('Failed to delete bot:', err);
            setBotError('Failed to delete bot');
        } finally {
            setIsLoading(false);
        }
    }, [botManageChannel, fetchBots, setBotError]);

    // Toggle bot enabled status
    const handleToggleBot = useCallback(async (botId: string, enabled: boolean) => {
        if (!botManageChannel) return;

        setIsLoading(true);
        try {
            const response = await fetch(`/api/bots/${botId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled }),
            });

            if (response.ok) {
                await fetchBots(botManageChannel.id);
                setBotError('');
            } else {
                const error = await response.json();
                setBotError(error.message || 'Failed to toggle bot');
            }
        } catch (err) {
            console.error('Failed to toggle bot:', err);
            setBotError('Failed to toggle bot');
        } finally {
            setIsLoading(false);
        }
    }, [botManageChannel, fetchBots, setBotError]);

    // Regenerate bot token
    const handleRegenerateToken = useCallback(async (botId: string) => {
        if (!botManageChannel) return;

        setIsLoading(true);
        try {
            const response = await fetch(`/api/bots/${botId}/regenerate-token`, {
                method: 'POST',
            });

            if (response.ok) {
                await fetchBots(botManageChannel.id);
                setBotError('');
            } else {
                const error = await response.json();
                setBotError(error.message || 'Failed to regenerate token');
            }
        } catch (err) {
            console.error('Failed to regenerate token:', err);
            setBotError('Failed to regenerate token');
        } finally {
            setIsLoading(false);
        }
    }, [botManageChannel, fetchBots, setBotError]);

    // Copy token to clipboard
    const copyTokenToClipboard = useCallback(async (token: string) => {
        try {
            await navigator.clipboard.writeText(token);
            // Could add a success message here
        } catch (err) {
            console.error('Failed to copy token:', err);
            setBotError('Failed to copy token');
        }
    }, [setBotError]);

    // Handle bot name change
    const handleBotNameChange = useCallback((name: string) => {
        setNewBotName(name);
        if (botError && name.trim()) {
            setBotError('');
        }
    }, [setNewBotName, botError, setBotError]);

    // Handle bot description change
    const handleBotDescriptionChange = useCallback((description: string) => {
        setNewBotDescription(description);
    }, [setNewBotDescription]);

    // Clear bot error
    const clearBotError = useCallback(() => {
        setBotError('');
    }, [setBotError]);

    return {
        // State
        bots,
        botManageChannel,
        newBotName,
        newBotDescription,
        botError,
        botDialogOpen,
        createBotDialogOpen,
        isLoading,

        // Actions
        fetchBots,
        openBotDialog,
        closeBotDialog,
        openCreateBotDialog,
        closeCreateBotDialog,
        handleCreateBot,
        handleDeleteBot,
        handleToggleBot,
        handleRegenerateToken,
        copyTokenToClipboard,

        // Input handlers
        handleBotNameChange,
        handleBotDescriptionChange,

        // Utilities
        clearBotError
    };
}