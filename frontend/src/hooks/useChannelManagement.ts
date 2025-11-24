import { useCallback, useEffect } from 'react';
import { useDashboardStore } from '@/store/dashboardStore';
import type { Channel } from '@/hooks/useNatsClient';
// Imports removed for simplified version

export function useChannelManagement(isAuthenticated: boolean, publicKey: string | null) {
    const {
        localChannels,
        setLocalChannels,
        userChannels,
        setUserChannels,
        isLoadingUserChannels,
        setIsLoadingUserChannels,
        enableUserSorting,
        setEnableUserSorting,
        errorMessage,
        setErrorMessage,
        editChannelId,
        setEditChannelId,
        editChannelDescription,
        setEditChannelDescription,
        editPersistMessages,
        setEditPersistMessages,
        channelToDelete,
        setChannelToDelete,
        autoSwitchOnNewMessage,
        toggleAutoSwitch
    } = useDashboardStore();

    // Refresh all channel data
    const refreshAllChannelData = useCallback(async () => {
        if (!isAuthenticated) {
            setLocalChannels([]);
            setUserChannels([]);
            setEnableUserSorting(false);
            return;
        }

        setIsLoadingUserChannels(true);
        setErrorMessage('');

        try {
            // Simplified version - just set empty arrays for now
            // In a real implementation, you would fetch from API
            setLocalChannels([]);
            setUserChannels([]);
            setEnableUserSorting(false);
        } catch (error) {
            console.error('Failed to refresh channel data:', error);
            setErrorMessage('Failed to load channels');
            setLocalChannels([]);
            setUserChannels([]);
            setEnableUserSorting(false);
        } finally {
            setIsLoadingUserChannels(false);
        }
    }, [
        isAuthenticated,
        setIsLoadingUserChannels,
        setLocalChannels,
        setUserChannels,
        setEnableUserSorting,
        setErrorMessage
    ]);

    // Create new channel
    const handleCreateChannel = useCallback(async (
        name: string,
        _description: string,
        _persistMessages: boolean,
        _maxAge: number,
        _maxMsgs: number
    ) => {
        try {
            if (!name.trim()) {
                setErrorMessage('Channel name is required');
                return;
            }

            // Simplified version - just log for now
            console.log('Creating channel:', name);
            setErrorMessage('');
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to create channel';
            setErrorMessage(message);
        }
    }, [setErrorMessage]);

    // Update existing channel
    const handleUpdateChannel = useCallback(async () => {
        if (!editChannelId || !publicKey) return;

        try {
            // Simplified version - just log for now
            console.log('Updating channel:', editChannelId);
            setErrorMessage('');
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to update channel';
            setErrorMessage(message);
        }
    }, [editChannelId, publicKey, setErrorMessage]);

    // Delete channel
    const handleDeleteChannel = useCallback(async () => {
        if (!channelToDelete || !publicKey) return;

        try {
            // Simplified version - just log for now
            console.log('Deleting channel:', channelToDelete.id);
            setChannelToDelete(null);
            setErrorMessage('');
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to delete channel';
            setErrorMessage(message);
            setChannelToDelete(null);
        }
    }, [channelToDelete, publicKey, setErrorMessage, setChannelToDelete]);

    // Open edit dialog
    const openEditDialog = useCallback((channel: Channel) => {
        setEditChannelId(channel.id);
        setEditChannelDescription(channel.description || '');
        setEditPersistMessages(channel.persist_messages);
    }, [setEditChannelId, setEditChannelDescription, setEditPersistMessages]);

    // Open delete dialog
    const openDeleteDialog = useCallback((channel: Channel) => {
        setChannelToDelete(channel);
    }, [setChannelToDelete]);

    // Toggle auto-switch
    const handleToggleAutoSwitch = useCallback(() => {
        const next = !autoSwitchOnNewMessage;
        toggleAutoSwitch();
        if (typeof window !== 'undefined') {
            const stored = window.localStorage.getItem('litechat-auto-switch');
            console.log(`[Dashboard] Stored value in localStorage: ${stored}`);
            console.log(`[Dashboard] Auto-switch on new message: ${next ? 'enabled' : 'disabled'}`);
        }
    }, [autoSwitchOnNewMessage, toggleAutoSwitch]);

    // Load initial data
    useEffect(() => {
        refreshAllChannelData();
    }, [refreshAllChannelData]);

    return {
        // State
        localChannels,
        userChannels,
        isLoadingUserChannels,
        enableUserSorting,
        errorMessage,
        editChannelId,
        editChannelDescription,
        editPersistMessages,
        channelToDelete,

        // Actions
        refreshAllChannelData,
        handleCreateChannel,
        handleUpdateChannel,
        handleDeleteChannel,
        openEditDialog,
        openDeleteDialog,
        handleToggleAutoSwitch,

        // State setters
        setEditChannelDescription,
        setEditPersistMessages
    };
}