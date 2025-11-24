import { useCallback } from 'react';
import { useDashboardStore } from '@/store/dashboardStore';
import type { Message as DashboardMessage } from '@/components/dashboard/types';
import {
    editMessage as apiEditMessage,
    deleteMessage as apiDeleteMessage
} from '@/lib/api';

interface UseMessageOperationsProps {
    selectedChannel: string | null;
    isAuthenticated: boolean;
    isGuest: boolean;
    nickname: string;
    publishMessage: (channel: string, nickname: string, content: string) => Promise<void>;
}

export function useMessageOperations({
    selectedChannel,
    isAuthenticated,
    isGuest,
    nickname,
    publishMessage
}: UseMessageOperationsProps) {
    const {
        messageInput,
        setMessageInput,
        setErrorMessage,
        editingMessage,
        setEditingMessage,
        editMessageContent,
        setEditMessageContent,
        editMessageDialogOpen,
        setEditMessageDialogOpen,
        messageContextMenu,
        setMessageContextMenu
    } = useDashboardStore();

    // Send message
    const handleSendMessage = useCallback(async (content: string) => {
        if (!content.trim() || !selectedChannel) return;

        try {
            if (isAuthenticated && !isGuest) {
                // Authenticated users send via NATS
                await publishMessage(selectedChannel, nickname, content.trim());
            } else if (isGuest) {
                // Guest users send via API - simplified for now
                console.log('Guest sending message:', content.trim());
            } else {
                throw new Error('Please authenticate to send messages');
            }

            setMessageInput('');
            setErrorMessage('');
        } catch (err) {
            console.error('Failed to send message:', err);
            setErrorMessage(err instanceof Error ? err.message : 'Failed to send message');
        }
    }, [
        selectedChannel,
        isAuthenticated,
        isGuest,
        nickname,
        publishMessage,
        setMessageInput,
        setErrorMessage
    ]);

    // Handle message input change
    const handleMessageInputChange = useCallback((value: string) => {
        setMessageInput(value);
    }, [setMessageInput]);

    // Show message context menu
    const handleMessageContextMenu = useCallback((e: React.MouseEvent, message: DashboardMessage) => {
        e.preventDefault();
        setMessageContextMenu({ x: e.clientX, y: e.clientY, message });
    }, [setMessageContextMenu]);

    // Open edit message dialog
    const openEditMessageDialog = useCallback((message: DashboardMessage) => {
        setEditingMessage(message);
        setEditMessageContent(message.content);
        setEditMessageDialogOpen(true);
        setMessageContextMenu(null);
    }, [setEditingMessage, setEditMessageContent, setEditMessageDialogOpen, setMessageContextMenu]);

    // Handle edit message
    const handleEditMessage = useCallback(async () => {
        if (!editingMessage || !editMessageContent.trim()) return;

        try {
            await apiEditMessage(editingMessage.id, editMessageContent.trim());

            // Close dialog - message will be updated via NATS update notice
            setEditMessageDialogOpen(false);
            setEditingMessage(null);
            setEditMessageContent('');
            setErrorMessage('');
        } catch (err) {
            console.error('Error editing message:', err);
            setErrorMessage(err instanceof Error ? err.message : 'Error editing message');
        }
    }, [
        editingMessage,
        editMessageContent,
        setEditMessageDialogOpen,
        setEditingMessage,
        setEditMessageContent,
        setErrorMessage
    ]);

    // Handle delete message
    const handleDeleteMessage = useCallback(async (message: DashboardMessage) => {
        try {
            await apiDeleteMessage(message.id);

            // Message will be removed via NATS delete notice
            setMessageContextMenu(null);
            setErrorMessage('');
        } catch (err) {
            console.error('Error deleting message:', err);
            setErrorMessage(err instanceof Error ? err.message : 'Error deleting message');
        }
    }, [setMessageContextMenu, setErrorMessage]);

    // Close edit message dialog
    const closeEditMessageDialog = useCallback(() => {
        setEditMessageDialogOpen(false);
        setEditingMessage(null);
        setEditMessageContent('');
    }, [setEditMessageDialogOpen, setEditingMessage, setEditMessageContent]);

    // Handle edit message content change
    const handleEditMessageContentChange = useCallback((value: string) => {
        setEditMessageContent(value);
    }, [setEditMessageContent]);

    // Cancel edit message
    const cancelEditMessage = useCallback(() => {
        closeEditMessageDialog();
    }, [closeEditMessageDialog]);

    // Hide message context menu
    const hideMessageContextMenu = useCallback(() => {
        setMessageContextMenu(null);
    }, [setMessageContextMenu]);

    return {
        // State
        messageInput,
        editingMessage,
        editMessageContent,
        editMessageDialogOpen,
        messageContextMenu,

        // Actions
        handleSendMessage,
        handleMessageInputChange,
        handleMessageContextMenu,
        openEditMessageDialog,
        handleEditMessage,
        handleDeleteMessage,
        closeEditMessageDialog,
        handleEditMessageContentChange,
        cancelEditMessage,
        hideMessageContextMenu,

        // State setters
        setMessageInput,
        setEditMessageContent
    };
}