import type { Channel } from "@/hooks/useNatsClient";
import type { Message } from "@/components/dashboard/types";
import {
  createChannel as apiCreateChannel,
  deleteChannel as apiDeleteChannel,
  deleteMessage as apiDeleteMessage,
  editMessage as apiEditMessage,
  sendChannelMessage as apiSendChannelMessage,
  sendGroupMessage as apiSendGroupMessage,
  sendPrivateMessage as apiSendPrivateMessage,
  updateChannel as apiUpdateChannel,
  uploadFile as apiUploadFile,
  leaveChannel
} from "@/lib/api";
import { logger } from "@/lib/logger";
import { signChannelMessage } from "@/lib/message";
import { useCallback, useState } from "react";

interface UseChannelActionsProps {
  isAuthenticated: boolean;
  publicKey: string | null;
  nickname: string | null;
  selectedChannel: string | null;
  selectedChannelInfo: Channel | null;
  publishMessage: (channelId: string, nickname: string, content: string) => Promise<void>;
  setSelectedChannel: (channelId: string | null) => void;
  refreshAllChannelData: () => Promise<void>;
  setErrorMessage: (msg: string) => void;
  setMessageInput: (input: string) => void;
}

/**
 * useChannelActions - 动作逻辑 hooks
 * 将 handleCreateChannel、handleUpdateChannel、handleDeleteChannel、handleSendMessage 等 API 操作拆到 useChannelActions
 * 共用错误处理和 loading 状态
 */
export function useChannelActions({
  isAuthenticated,
  publicKey,
  nickname,
  selectedChannel,
  selectedChannelInfo,
  publishMessage,
  setSelectedChannel,
  refreshAllChannelData,
  setErrorMessage,
  setMessageInput
}: UseChannelActionsProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Centralized error handling
  const handleError = useCallback((err: unknown, fallbackMessage: string) => {
    const message = err instanceof Error ? err.message : fallbackMessage;
    setError(message);
    setErrorMessage(message);
    logger.error(fallbackMessage, err);
    setLoading(false);
  }, [setErrorMessage]);

  // Clear error
  const clearError = useCallback(() => {
    setError(null);
    setErrorMessage("");
  }, [setErrorMessage]);

  // Helper to normalize conversation type metadata
  const resolveConversationType = useCallback((channelInfo: Channel | null): Channel['conversation_type'] | null => {
    if (!channelInfo) return null;
    if (channelInfo.type === 'conversation') {
      return channelInfo.conversation_type || (channelInfo.target_user ? 'private_message' : 'group');
    }
    if (channelInfo.type === 'private_message' || channelInfo.type === 'dm') {
      return 'private_message';
    }
    if (channelInfo.type === 'group') {
      return 'group';
    }
    return null;
  }, []);

  // Helper function to determine which API endpoint to use
  const shouldUsePrivateMessageAPI = useCallback((channelInfo: Channel | null) => {
    return resolveConversationType(channelInfo) === 'private_message';
  }, [resolveConversationType]);

  // Helper function to determine which API endpoint to use
  const shouldUseGroupMessageAPI = useCallback((channelInfo: Channel | null) => {
    return resolveConversationType(channelInfo) === 'group';
  }, [resolveConversationType]);

  // Helper function to determine which API endpoint to use
  const shouldUseChannelMessageAPI = useCallback((channelInfo: Channel | null) => {
    if (!channelInfo) return false;
    // Use channel messages API for regular channels only (public, owner)
    // DMs, conversations, and groups use their specific APIs
    const channelType = channelInfo.type;
    return channelType === 'public' || channelType === 'owner';
  }, []);

  // Send message
  const handleSendMessage = useCallback(async (e: React.FormEvent, messageInput: string) => {
    e.preventDefault();
    if (!messageInput.trim() || !nickname || !selectedChannel) return;

    setLoading(true);
    clearError();

    try {
      if (isAuthenticated) {
        // Determine which API endpoint to use
        const isPrivate = shouldUsePrivateMessageAPI(selectedChannelInfo);
        const isGroup = shouldUseGroupMessageAPI(selectedChannelInfo);

        // Sign the channel message (Authenticated User)
        const signedMsg = await signChannelMessage(
          selectedChannel,
          nickname || "",
          messageInput.trim(),
          'text' // message type
        );

        // Send the signed message via appropriate API
        if (isPrivate) {
          logger.log(`[useChannelActions] Using private-messages API for DM channel`);
          await apiSendPrivateMessage(
            signedMsg.channel,
            signedMsg.content,
            signedMsg.message_id,
            signedMsg.timestamp,
            signedMsg.message_pubkey,
            signedMsg.message_signature,
            signedMsg.message_type,
            signedMsg.reply_to
          );
        } else if (isGroup) {
          logger.log(`[useChannelActions] Using group-messages API for group channel`);
          await apiSendGroupMessage(
            signedMsg.channel,
            signedMsg.content,
            signedMsg.message_id,
            signedMsg.timestamp,
            signedMsg.message_pubkey,
            signedMsg.message_signature,
            signedMsg.message_type,
            signedMsg.reply_to
          );
        } else {
          logger.log(`[useChannelActions] Using enhanced channel-messages API for public channel type: ${selectedChannelInfo?.type}`);
          await apiSendChannelMessage(
            signedMsg.channel,
            signedMsg.content,
            signedMsg.message_id,
            signedMsg.timestamp,
            signedMsg.message_pubkey,
            signedMsg.message_signature,
            signedMsg.message_type,
            signedMsg.reply_to
          );
        }
      } else {
        // Guest User: Send directly to NATS (unsigned)
        await publishMessage(selectedChannel, nickname, messageInput.trim());
      }

      setMessageInput("");
    } catch (err) {
      handleError(err, "Failed to send message");
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, nickname, selectedChannel, selectedChannelInfo, publicKey, publishMessage, setMessageInput, handleError, clearError, shouldUsePrivateMessageAPI, shouldUseGroupMessageAPI, shouldUseChannelMessageAPI]);

  // Create channel
  const handleCreateChannel = useCallback(async (
    channelName: string,
    channelDescription: string,
    persistMessages: boolean,
    maxAge: number,
    maxMsgs: number,
    callbacks: {
      setNewChannelName: (name: string) => void;
      setNewChannelDescription: (desc: string) => void;
      setPersistMessages: (persist: boolean) => void;
      setMaxAge: (age: number) => void;
      setMaxMsgs: (msgs: number) => void;
      setChannelDialogOpen: (open: boolean) => void;
    }
  ) => {
    logger.log("handleCreateChannel", channelName, channelDescription, persistMessages, maxAge, maxMsgs);

    if (!channelName.trim()) {
      handleError(new Error("Channel name is required"), "Channel name is required");
      return;
    }

    setLoading(true);
    clearError();

    try {
      const newChannel = await apiCreateChannel(
        channelName.trim(),
        channelDescription.trim(),
        persistMessages,
        !persistMessages ? maxAge : undefined,
        !persistMessages ? maxMsgs : undefined
      );

      // Reset form
      callbacks.setNewChannelName("");
      callbacks.setNewChannelDescription("");
      callbacks.setPersistMessages(true);
      callbacks.setMaxAge(7);
      callbacks.setMaxMsgs(1000);
      callbacks.setChannelDialogOpen(false);

      // Refresh channel list to show the new channel
      await refreshAllChannelData();

      // Automatically select the newly created channel
      if (newChannel && newChannel.id) {
        setSelectedChannel(newChannel.id);
      }
    } catch (err) {
      handleError(err, "Failed to create channel");
    } finally {
      setLoading(false);
    }
  }, [handleError, clearError, refreshAllChannelData, setSelectedChannel]);

  // Update channel
  const handleUpdateChannel = useCallback(async (
    channelId: string,
    description: string,
    persistMessages: boolean,
    callbacks: {
      setEditChannelId: (id: string | null) => void;
      setEditChannelDescription: (desc: string) => void;
      setEditPersistMessages: (persist: boolean) => void;
      setEditChannelDialogOpen: (open: boolean) => void;
    }
  ) => {
    if (!channelId) return;

    setLoading(true);
    clearError();

    try {
      await apiUpdateChannel(channelId, {
        description: description.trim(),
        persist_messages: persistMessages,
      });

      // Reset form
      callbacks.setEditChannelId(null);
      callbacks.setEditChannelDescription("");
      callbacks.setEditPersistMessages(true);
      callbacks.setEditChannelDialogOpen(false);

      // Refresh channel list to show updated info
      await refreshAllChannelData();
    } catch (err) {
      handleError(err, "Failed to update channel");
    } finally {
      setLoading(false);
    }
  }, [handleError, clearError, refreshAllChannelData]);

  // Leave channel (for all users including admins)
  const handleLeaveChannel = useCallback(async (
    channel: Channel,
    callbacks: {
      setLeaveChannelDialogOpen: (open: boolean) => void;
      setChannelToLeave: (channel: Channel | null) => void;
    }
  ) => {
    if (!channel || !publicKey) return;

    setLoading(true);
    clearError();

    try {
      // Always use leave operation (not delete)
      await leaveChannel(publicKey, channel.id);
      logger.log(`[useChannelActions] User left channel: ${channel.name} (type: ${channel.type})`);

      // If the left channel was selected, clear selection
      if (selectedChannel === channel.id) {
        setSelectedChannel(null);
      }

      // Close dialog
      callbacks.setLeaveChannelDialogOpen(false);
      callbacks.setChannelToLeave(null);

      // Refresh channel list to remove the channel
      await refreshAfterChannelAction(channel, 'left');
    } catch (err) {
      handleError(err, "Failed to leave channel");
      // Keep dialog open on error so user can retry
    } finally {
      setLoading(false);
    }
  }, [publicKey, selectedChannel, setSelectedChannel, handleError, clearError, refreshAllChannelData]);

  // Delete channel (admin only - completely removes channel for all users)
  const handleDeleteChannel = useCallback(async (
    channel: Channel,
    callbacks: {
      setDeleteChannelDialogOpen: (open: boolean) => void;
      setChannelToDelete: (channel: Channel | null) => void;
    }
  ) => {
    if (!channel || !publicKey) return;

    setLoading(true);
    clearError();

    try {
      // Use delete operation (completely removes channel)
      await apiDeleteChannel(channel.id);
      logger.log(`[useChannelActions] Admin deleted channel: ${channel.name}`);

      // If the deleted channel was selected, clear selection
      if (selectedChannel === channel.id) {
        setSelectedChannel(null);
      }

      // Close dialog
      callbacks.setDeleteChannelDialogOpen(false);
      callbacks.setChannelToDelete(null);

      // Refresh channel list to remove the channel
      await refreshAfterChannelAction(channel, 'deleted');
    } catch (err) {
      handleError(err, "Failed to delete channel");
      // Keep dialog open on error so user can retry
    } finally {
      setLoading(false);
    }
  }, [publicKey, selectedChannel, setSelectedChannel, handleError, clearError, refreshAllChannelData]);

  // Helper function to handle post-action refresh
  const refreshAfterChannelAction = useCallback(async (channel: Channel, action: 'left' | 'deleted') => {
    logger.log(`[useChannelActions] Refreshing channel data after ${action}: ${channel.name}`);

    // Clear any cached data for this specific channel to prevent stale data
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        await caches.delete(`channel-${channel.id}`);
      }
    } catch (cacheErr) {
      // Ignore cache clearing errors
    }

    await refreshAllChannelData();

    // Add a small delay to ensure state updates are processed
    await new Promise(resolve => setTimeout(resolve, 100));

    // Force update of NATS client channel list if needed
    if (window.dispatchEvent) {
      window.dispatchEvent(new CustomEvent('channelListUpdated', {
        detail: { channelId: channel.id, action }
      }));
    }

    logger.log(`[useChannelActions] Successfully refreshed channel data after ${action}: ${channel.name}`);
  }, [refreshAllChannelData]);

  // Edit message
  const handleEditMessage = useCallback(async (
    messageId: string,
    content: string,
    callbacks: {
      setEditMessageDialogOpen: (open: boolean) => void;
      setEditingMessage: (message: Message | null) => void;
      setEditMessageContent: (content: string) => void;
    }
  ) => {
    if (!content.trim()) return;

    setLoading(true);
    clearError();

    try {
      await apiEditMessage(messageId, content.trim());

      // Close dialog - message will be updated via NATS update notice
      callbacks.setEditMessageDialogOpen(false);
      callbacks.setEditingMessage(null);
      callbacks.setEditMessageContent("");
    } catch (err) {
      handleError(err, "Error editing message");
    } finally {
      setLoading(false);
    }
  }, [handleError, clearError]);

  // Delete message
  const handleDeleteMessage = useCallback(async (
    messageId: string,
    callbacks: {
      setMessageContextMenu: (menu: { x: number; y: number; message: Message } | null) => void;
    }
  ) => {
    setLoading(true);
    clearError();

    try {
      await apiDeleteMessage(messageId);

      // Message will be removed via NATS delete notice
      callbacks.setMessageContextMenu(null);
    } catch (err) {
      handleError(err, "Error deleting message");
    } finally {
      setLoading(false);
    }
  }, [handleError, clearError]);

  // Upload file
  const handleUploadFile = useCallback(async (
    file: File,
    channelId: string,
    callbacks: {
      setUploadingFiles: (updater: (prev: string[]) => string[]) => void;
    }
  ) => {
    const fileName = file.name;
    callbacks.setUploadingFiles(prev => [...prev, fileName]);

    try {
      // Upload file with channel context
      const uploadResult = await apiUploadFile(file, channelId);

      const fileType = file.type.startsWith("image/") ? "Image" : "File";
      const fileSizeLabel = (file.size / 1024).toFixed(2);

      const attachmentMeta = {
        id: uploadResult.id,
        filename: uploadResult.filename ?? uploadResult.file ?? file.name,
        originalName: uploadResult.original_filename ?? file.name,
        mimeType: uploadResult.mime_type ?? file.type,
        size: uploadResult.size ?? file.size,
        url: uploadResult.url,
      };

      const messagePayload = {
        type: "attachment",
        text: `[${fileType}] ${fileName} (${fileSizeLabel} KB)`,
        attachment: attachmentMeta,
      };

      await publishMessage(channelId, nickname || "Anonymous", JSON.stringify(messagePayload));

      return uploadResult;
    } catch (err) {
      handleError(err, `Failed to upload ${fileName}`);
      throw err;
    } finally {
      callbacks.setUploadingFiles(prev => prev.filter(f => f !== fileName));
    }
  }, [publishMessage, nickname, handleError]);

  return {
    // State
    loading,
    error,
    clearError,

    // Actions
    handleSendMessage,
    handleCreateChannel,
    handleUpdateChannel,
    handleLeaveChannel,
    handleDeleteChannel,
    handleEditMessage,
    handleDeleteMessage,
    handleUploadFile
  };
}
