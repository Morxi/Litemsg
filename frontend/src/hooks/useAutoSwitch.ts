import { useCallback } from 'react';
import { useDashboardStore } from '@/store/dashboardStore';
import type { Message as NatsMessage } from '@/hooks/useNatsClient';

interface UseAutoSwitchProps {
    selectedChannel: string | null;
    publicKey: string | null;
    localChannels: Array<{ id: string; type: string; isLeft?: boolean }>;
    isAdmin: boolean;
}

export function useAutoSwitch({ selectedChannel, publicKey, localChannels, isAdmin }: UseAutoSwitchProps) {
    const {
        autoSwitchOnNewMessage,
        setSelectedChannel,
        setUnreadCounts,
        unreadCounts
    } = useDashboardStore();

    // Update unread count for a channel
    const updateUnreadCount = useCallback((channelId: string, timestamp: string) => {
        setUnreadCounts((prev) => {
            const newCounts = new Map(prev);
            const currentCount = newCounts.get(channelId) || 0;
            const lastReadTimestamp = localStorage.getItem(`lastRead_${channelId}`);

            // Only increment if message is newer than last read timestamp
            if (!lastReadTimestamp || timestamp > lastReadTimestamp) {
                newCounts.set(channelId, currentCount + 1);
            }
            return newCounts;
        });
    }, [setUnreadCounts]);

    // Handle new message and auto-switch logic
    const handleNewMessage = useCallback((channelId: string, message: NatsMessage) => {
        // Don't process messages from current user for unread counts
        if (message.pubkey !== publicKey) {
            // Only increment unread count if not currently viewing this channel
            // OR if viewing the channel but page doesn't have focus
            if (selectedChannel !== channelId || !document.hasFocus()) {
                updateUnreadCount(channelId, message.timestamp);
            }
        }

        // Check if auto-switch is enabled
        if (!autoSwitchOnNewMessage) {
            console.log(`[AutoSwitch] Auto-switch is disabled, skipping auto-switch logic`);
            return;
        }

        // Don't switch if the message is from the current user
        if (message.pubkey === publicKey) {
            return;
        }

        // Auto-switch logic: only switch if user is not currently in an active channel
        // or if the message is a DM (higher priority)
        const selectedIsSaved = selectedChannel ? (localChannels.find(ch => ch.id === selectedChannel)?.type === 'owner') : false;
        const shouldAutoSwitch = !selectedChannel || selectedIsSaved ||
            (selectedChannel === channelId && !document.hasFocus()); // if same channel but user not focused

        // Higher priority for private_message messages
        const isDMChannel = localChannels.find(ch => ch.id === channelId && ch.type === 'private_message');
        const isHighPriority = isDMChannel ||
            message.is_mention ||
            message.is_private ||
            (isAdmin && message.sender_type === 'bot') ||
            message.sender_type === 'system';

        console.log(`[AutoSwitch] Conditions: shouldAutoSwitch=${shouldAutoSwitch}, isHighPriority=${isHighPriority}, selectedChannel=${selectedChannel}, channelId=${channelId}`);

        if (shouldAutoSwitch && isHighPriority && selectedChannel !== channelId) {
            console.log(`[AutoSwitch] Auto-switching to channel ${channelId} (conditions met)`);
            setSelectedChannel(channelId);

            // Update unread counts - clear unread for this channel since we're switching to it
            setUnreadCounts(prev => {
                const newCounts = new Map(prev);
                newCounts.delete(channelId);
                return newCounts;
            });

            // Mark as read
            localStorage.setItem(`lastRead_${channelId}`, message.timestamp);
        } else {
            console.log(`[AutoSwitch] Not auto-switching. shouldAutoSwitch=${shouldAutoSwitch}, isHighPriority=${isHighPriority}`);
        }
    }, [
        publicKey,
        selectedChannel,
        localChannels,
        isAdmin,
        autoSwitchOnNewMessage,
        updateUnreadCount,
        setSelectedChannel,
        setUnreadCounts
    ]);

    // Get unread count for a channel
    const getUnreadCount = useCallback((channelId: string): number => {
        return unreadCounts.get(channelId) || 0;
    }, [unreadCounts]);

    // Mark channel as read
    const markChannelAsRead = useCallback((channelId: string) => {
        setUnreadCounts(prev => {
            const newCounts = new Map(prev);
            newCounts.delete(channelId);
            return newCounts;
        });

        // Update last read timestamp
        localStorage.setItem(`lastRead_${channelId}`, new Date().toISOString());
    }, [setUnreadCounts]);

    // Get total unread count
    const getTotalUnreadCount = useCallback((): number => {
        return Array.from(unreadCounts.values()).reduce((total, count) => total + count, 0);
    }, [unreadCounts]);

    // Check if channel should show unread indicator
    const shouldShowUnreadIndicator = useCallback((channelId: string): boolean => {
        const unreadCount = getUnreadCount(channelId);
        return unreadCount > 0 && channelId !== selectedChannel;
    }, [getUnreadCount, selectedChannel]);

    return {
        // Actions
        handleNewMessage,
        updateUnreadCount,
        markChannelAsRead,

        // Getters
        getUnreadCount,
        getTotalUnreadCount,
        shouldShowUnreadIndicator,

        // State
        autoSwitchOnNewMessage
    };
}