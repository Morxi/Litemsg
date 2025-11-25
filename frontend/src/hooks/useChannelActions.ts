import type { ChannelInfo } from "@/hooks/useChannelInfo";
import type { Channel } from "@/hooks/useNatsClient";
import type { Conversation } from "@/lib/api";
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
  leaveChannel,
  getConversationDetails
} from "@/lib/api";
import { logger } from "@/lib/logger";
import { signChannelMessage } from "@/lib/message";
import { useDashboardStore } from "@/store/dashboardStore";
import { useCallback, useState } from "react";

interface UseChannelActionsProps {
  isAuthenticated: boolean;
  publicKey: string | null;
  nickname: string | null;
  selectedChannel: string | null;
  selectedChannelInfo: ChannelInfo;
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

  // Get store functions
  const { localChannels, getConversation, setConversation } = useDashboardStore();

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
  const resolveConversationType = useCallback((channelInfo: ChannelInfo): Channel['conversation_type'] | null => {
    if (!channelInfo) return null;

    // Handle Conversation objects
    if ('type' in channelInfo && (channelInfo as Conversation).type === 'private_message') {
      return 'private_message';
    }

    if ('type' in channelInfo && (channelInfo as Conversation).type === 'group') {
      return 'group';
    }

    // Handle Channel objects
    if ('type' in channelInfo && (channelInfo as Channel).type === 'conversation') {
      return (channelInfo as Channel).conversation_type || ((channelInfo as Channel).target_user ? 'private_message' : 'group');
    }

    // Handle direct private message or DM channels
    if ((channelInfo as Channel).type === 'private_message' || (channelInfo as Channel).type === 'dm') {
      return 'private_message';
    }

    // Handle group type channels
    if ((channelInfo as Channel).type === 'group') {
      return 'group';
    }

    // Check if channel has conversation_type metadata that indicates it's a private conversation
    if ((channelInfo as Channel).conversation_type === 'private_message') {
      return 'private_message';
    }

    if ((channelInfo as Channel).conversation_type === 'group') {
      return 'group';
    }

    // Check if this is a private channel with target_user (indicating DM)
    if ((channelInfo as Channel).target_user) {
      return 'private_message';
    }

    return null;
  }, []);

  // Helper function to determine which API endpoint to use
  const shouldUsePrivateMessageAPI = useCallback((channelInfo: ChannelInfo) => {
    return resolveConversationType(channelInfo) === 'private_message';
  }, [resolveConversationType]);

  // Helper function to determine which API endpoint to use
  const shouldUseGroupMessageAPI = useCallback((channelInfo: ChannelInfo) => {
    return resolveConversationType(channelInfo) === 'group';
  }, [resolveConversationType]);

  // Helper function to determine which API endpoint to use
  const shouldUseChannelMessageAPI = useCallback((channelInfo: ChannelInfo) => {
    if (!channelInfo) return false;
    // Use channel messages API for regular channels only (public, owner)
    // DMs, conversations, and groups use their specific APIs
    const channelType = (channelInfo as Channel).type;
    return channelType === 'public' || channelType === 'owner';
  }, []);

  // Determine message type and API endpoint based on channel
  const determineMessageType = useCallback((channelInfo: ChannelInfo) => {
    if (!channelInfo) {
      logger.warn('[determineMessageType] No channelInfo provided');
      return 'channel-messages';
    }

    // Debug: Log the actual channelInfo structure
    logger.log('[determineMessageType] channelInfo:', {
      type: channelInfo?.type,
      conversation_type: (channelInfo as any)?.conversation_type,
      target_user: (channelInfo as any)?.target_user,
      id: (channelInfo as any)?.id,
      allKeys: Object.keys(channelInfo)
    });

    // Check if it's a Conversation object (has type field from Conversation interface)
    if ('type' in channelInfo && (channelInfo as Conversation).type) {
      const conversationType = (channelInfo as Conversation).type;
      logger.log('[determineMessageType] Found Conversation type:', conversationType);

      switch (conversationType) {
        case 'private_message':
          return 'private-messages';
        case 'group':
          return 'group-messages';
        default:
          return 'channel-messages';
      }
    }

    // Check if it's a Channel object with conversation_type metadata
    if ('conversation_type' in channelInfo && (channelInfo as Channel).conversation_type) {
      const conversationType = (channelInfo as Channel).conversation_type;
      logger.log('[determineMessageType] Found Channel conversation_type:', conversationType);

      switch (conversationType) {
        case 'private_message':
          return 'private-messages';
        case 'group':
          return 'group-messages';
        default:
          break;
      }
    }

    // Check Channel type fields
    const channelType = (channelInfo as Channel)?.type;
    logger.log('[determineMessageType] Checking Channel type:', channelType);

    switch (channelType) {
      case 'private_message':
      case 'dm':
        return 'private-messages';
      case 'group':
        return 'group-messages';
      case 'public':
      case 'owner':
        return 'channel-messages';
      default:
        // Final fallback: check for target_user (indicates DM)
        if ((channelInfo as Channel)?.target_user) {
          logger.log('[determineMessageType] Found target_user, treating as private message');
          return 'private-messages';
        }
        logger.log('[determineMessageType] Using fallback channel-messages');
        return 'channel-messages';
    }
  }, []);

  // Send message
  const handleSendMessage = useCallback(async (e: React.FormEvent, messageInput: string) => {
    e.preventDefault();

    // Basic validation
    if (!messageInput?.trim() || !nickname || !selectedChannel) {
      logger.warn('[handleSendMessage] Invalid input', {
        hasMessage: !!messageInput?.trim(),
        hasNickname: !!nickname,
        hasChannel: !!selectedChannel
      });
      return;
    }

    setLoading(true);
    clearError();

    try {
      const trimmedMessage = messageInput.trim();

      if (isAuthenticated) {
        // Get channel info - try selectedChannelInfo first, then fallback to dynamic lookup
        let effectiveChannelInfo = selectedChannelInfo;

        if (!effectiveChannelInfo) {
          try {
            // Try to get from store first (both localChannels and conversations cache)
            effectiveChannelInfo = localChannels.find(c => c.id === selectedChannel) ||
                                 getConversation(selectedChannel) || null;

            // If not found in store, fetch as conversation and cache it
            if (!effectiveChannelInfo) {
              logger.log('[handleSendMessage] Fetching and caching conversation details for:', selectedChannel);
              const conversation = await getConversationDetails(selectedChannel);
              setConversation(selectedChannel, conversation);
              effectiveChannelInfo = conversation;
            }
          } catch (error) {
            logger.warn('[handleSendMessage] Failed to fetch channel info:', error);
            effectiveChannelInfo = null;
          }
        }

        logger.info('[handleSendMessage] Sending authenticated message', {
          channel: selectedChannel,
          channelType: effectiveChannelInfo?.type,
          messageLength: trimmedMessage.length
        });

        // Sign the message
        const signedMsg = await signChannelMessage(
          selectedChannel,
          nickname,
          trimmedMessage,
          'text'
        );

        // Determine which API endpoint to use
        const apiEndpoint = determineMessageType(effectiveChannelInfo);
        logger.log(`[handleSendMessage] Using ${apiEndpoint} API`);

        // Send via appropriate API
        const messageParams = {
          channel: signedMsg.channel,
          content: signedMsg.content,
          messageId: signedMsg.message_id,
          timestamp: signedMsg.timestamp,
          messagePubkey: signedMsg.message_pubkey,
          messageSignature: signedMsg.message_signature,
          messageType: signedMsg.message_type,
          replyTo: signedMsg.reply_to
        };

        switch (apiEndpoint) {
          case 'private-messages':
            await apiSendPrivateMessage(
              messageParams.channel,
              messageParams.content,
              messageParams.messageId,
              messageParams.timestamp,
              messageParams.messagePubkey,
              messageParams.messageSignature,
              messageParams.messageType,
              messageParams.replyTo
            );
            break;
          case 'group-messages':
            await apiSendGroupMessage(
              messageParams.channel,
              messageParams.content,
              messageParams.messageId,
              messageParams.timestamp,
              messageParams.messagePubkey,
              messageParams.messageSignature,
              messageParams.messageType,
              messageParams.replyTo
            );
            break;
          default:
            await apiSendChannelMessage(
              messageParams.channel,
              messageParams.content,
              messageParams.messageId,
              messageParams.timestamp,
              messageParams.messagePubkey,
              messageParams.messageSignature,
              messageParams.messageType,
              messageParams.replyTo
            );
            break;
        }

      } else {
        // Guest user: send directly via NATS
        logger.info('[handleSendMessage] Sending guest message', {
          channel: selectedChannel,
          messageLength: trimmedMessage.length
        });

        await publishMessage(selectedChannel, nickname, trimmedMessage);
      }

      // Clear input on success
      setMessageInput("");
      logger.info('[handleSendMessage] Message sent successfully');

    } catch (error) {
      logger.error('[handleSendMessage] Failed to send message', error);
      handleError(error, "Failed to send message");
    } finally {
      setLoading(false);
    }
  }, [
    isAuthenticated,
    nickname,
    selectedChannel,
    selectedChannelInfo,
    publishMessage,
    setMessageInput,
    handleError,
    clearError,
    determineMessageType,
    localChannels,
    getConversation,
    setConversation
  ]);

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
      setEditingMessage: (message: any) => void;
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
      setMessageContextMenu: (menu: any) => void;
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
