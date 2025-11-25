// Enhanced Saved Messages Manager with Session-based NATS Integration
// Integrates with user sessions and provides real-time updates via NATS

import { useState, useCallback, useEffect, createContext, useContext, type ReactNode } from 'react';
import { useUserSession } from '@/hooks/useUserSession';
import { useNatsClient, type SavedMessage } from '@/hooks/useNatsClient';
import { useSavedMessagesNotifications } from '@/components/SystemNotifications';
import { logger } from '@/lib/logger';
import { apiRequest } from '@/lib/api';

interface EnhancedSavedMessageContextType {
  savedMessages: SavedMessage[];
  isLoading: boolean;
  isConnected: boolean;

  // Message operations
  saveMessage: (messageId: string, channelId: string, channelName: string, senderNickname: string, senderPubkey: string | null, content?: string, messageType?: string, originalTimestamp?: string, attachments?: Array<any>, category?: string, notes?: string, starred?: boolean) => Promise<void>;
  unsaveMessage: (savedMessageId: string) => Promise<void>;
  updateSavedMessage: (savedMessageId: string, updates: { category?: string; notes?: string; starred?: boolean }) => Promise<void>;

  // Query operations
  getSavedMessage: (savedMessageId: string) => SavedMessage | undefined;
  isMessageSaved: (messageId: string) => boolean;
  searchSavedMessages: (query: string) => SavedMessage[];

  // Session integration
  syncWithSession: () => Promise<void>;
  exportSavedMessages: (messageIds: string[], format?: 'json' | 'csv') => void;

  // Real-time status
  connectionStatus: 'connected' | 'connecting' | 'disconnected' | 'error';
  lastSyncTime: Date | null;
}

const EnhancedSavedMessageContext = createContext<EnhancedSavedMessageContextType | undefined>(undefined);

interface EnhancedSavedMessageProviderProps {
  children: ReactNode;
}

export function EnhancedSavedMessageProvider({ children }: EnhancedSavedMessageProviderProps) {
  const { session, subscribeToSessionChannel, unsubscribeFromSessionChannel } = useUserSession();
  const { publishMessage } = useNatsClient();
  const {
    showSavedMessage,
    showSaveError,
    showSyncComplete,
    showUnsavedMessage,
  } = useSavedMessagesNotifications();

  const [savedMessages, setSavedMessages] = useState<SavedMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'connecting' | 'disconnected' | 'error'>('disconnected');
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);

  // Initialize NATS connection when session is available
  useEffect(() => {
    if (!session?.nats_channel) {
      setIsConnected(false);
      setConnectionStatus('disconnected');
      return;
    }

    setConnectionStatus('connecting');
    setIsLoading(true);

    const handleSessionMessage = (message: any) => {
      logger.log('[EnhancedSavedMessages] Received session message:', message);

      // Handle different message types
      switch (message.type) {
        case 'saved_message':
        case 'notification':
          handleRealtimeMessage(message);
          break;
        case 'sync_request':
          handleSyncRequest(message);
          break;
        default:
          logger.log('[EnhancedSavedMessages] Unknown message type:', message.type);
      }
    };

    const connectToSession = async () => {
      try {
        const connected = await subscribeToSessionChannel(handleSessionMessage);
        setIsConnected(connected);
        setConnectionStatus(connected ? 'connected' : 'error');

        if (connected) {
          logger.log('[EnhancedSavedMessages] Connected to session channel:', session.nats_channel);
          // Initial sync when connected
          await syncWithSession();
        } else {
          logger.error('[EnhancedSavedMessages] Failed to connect to session channel');
        }
      } catch (error) {
        logger.error('[EnhancedSavedMessages] Error connecting to session:', error);
        setIsConnected(false);
        setConnectionStatus('error');
      } finally {
        setIsLoading(false);
      }
    };

    connectToSession();

    // Cleanup function
    return () => {
      unsubscribeFromSessionChannel();
      setIsConnected(false);
      setConnectionStatus('disconnected');
    };
  }, [session, subscribeToSessionChannel, unsubscribeFromSessionChannel]);

  // Handle real-time messages from NATS
  const handleRealtimeMessage = useCallback((message: any) => {
    try {
      switch (message.type) {
        case 'saved_message':
          if (message.action === 'created' || message.action === 'updated') {
            const savedMessage: SavedMessage = {
              id: message.data.id,
              messageId: message.data.message_id,
              channelId: message.data.channel_id,
              channelName: message.data.channel_name,
              senderNickname: message.data.sender_nickname,
              senderPubkey: message.data.sender_pubkey,
              content: message.data.content,
              messageType: message.data.message_type || 'text',
              originalTimestamp: message.data.original_timestamp,
              attachments: message.data.attachments || [],
              category: message.data.category,
              notes: message.data.notes,
              starred: message.data.starred || false,
              savedAt: message.data.saved_at,
              created: message.data.created,
              updated: message.data.updated,
            };

            setSavedMessages(prev => {
              const existingIndex = prev.findIndex(m => m.id === savedMessage.id);
              if (existingIndex >= 0) {
                const updated = [...prev];
                updated[existingIndex] = savedMessage;
                return updated;
              }
              return [savedMessage, ...prev];
            });

            logger.log('[EnhancedSavedMessages] Processed saved message update:', savedMessage.id);
          } else if (message.action === 'deleted') {
            setSavedMessages(prev => prev.filter(m => m.id !== message.data.id));
            logger.log('[EnhancedSavedMessages] Removed saved message:', message.data.id);
          }
          break;

        case 'notification':
          // Handle system notifications related to saved messages
          if (message.data.category === 'saved_messages') {
            logger.log('[EnhancedSavedMessages] Received saved messages notification:', message.data.content);
          }
          break;

        default:
          logger.log('[EnhancedSavedMessages] Unhandled message type:', message.type);
      }
    } catch (error) {
      logger.error('[EnhancedSavedMessages] Error processing real-time message:', error);
    }
  }, []);

  // Handle sync requests
  const handleSyncRequest = useCallback(async (message: any) => {
    try {
      logger.log('[EnhancedSavedMessages] Handling sync request:', message);
      await syncWithSession();
    } catch (error) {
      logger.error('[EnhancedSavedMessages] Error handling sync request:', error);
    }
  }, []);

  // Sync saved messages with server
  const syncWithSession = useCallback(async () => {
    if (!session) return;

    try {
      setIsLoading(true);

      const response = await apiRequest<{
        success: boolean;
        data: {
          messages: any[];
          total: number;
          synced_at: string;
        };
      }>({
        method: 'GET',
        path: '/messages/saved?sync=true',
      });

      // Convert API response to SavedMessage format
      const syncedMessages: SavedMessage[] = response.data.messages.map((msg: any) => ({
        id: msg.id,
        messageId: msg.message_id,
        channelId: msg.channel_id,
        channelName: msg.channel_name,
        senderNickname: msg.sender_nickname,
        senderPubkey: msg.sender_pubkey,
        content: msg.content,
        messageType: msg.message_type || 'text',
        originalTimestamp: msg.original_timestamp,
        attachments: msg.attachments || [],
        category: msg.category,
        notes: msg.notes,
        starred: msg.starred || false,
        savedAt: msg.saved_at,
        created: msg.created,
        updated: msg.updated,
      }));

      setSavedMessages(syncedMessages);
      setLastSyncTime(new Date());

      // Publish sync completion message if connected
      if (isConnected && session?.nats_channel) {
        await publishMessage(session.nats_channel, {
          id: `sync_${Date.now()}`,
          type: 'sync_complete',
          content: `Synced ${syncedMessages.length} saved messages`,
          timestamp: new Date().toISOString(),
          data: {
            count: syncedMessages.length,
            synced_at: response.data.synced_at,
          },
        });
      }

      logger.log('[EnhancedSavedMessages] Synced saved messages:', syncedMessages.length);

      // Show sync completion notification
      showSyncComplete(syncedMessages.length);
    } catch (error) {
      logger.error('[EnhancedSavedMessages] Failed to sync saved messages:', error);
      setConnectionStatus('error');
    } finally {
      setIsLoading(false);
    }
  }, [session, isConnected, publishMessage]);

  // Save a message with NATS integration
  const saveMessage = useCallback(async (
    messageId: string,
    channelId: string,
    channelName: string,
    senderNickname: string,
    senderPubkey: string | null,
    content?: string,
    messageType?: string,
    originalTimestamp?: string,
    attachments?: Array<any>,
    category?: string,
    notes?: string,
    starred?: boolean
  ) => {
    try {
      // Check if message is already saved
      if (savedMessages.some(msg => msg.messageId === messageId)) {
        logger.warn('[EnhancedSavedMessages] Message already saved:', messageId);
        return;
      }

      // Call API to save message
      const result = await apiRequest<any>({
        method: 'POST',
        path: '/messages/save',
        body: {
          messageId,
          channelId,
          channelName,
          sender: senderNickname,
          senderPubkey,
          content,
          messageType,
          originalTimestamp,
          attachments,
          category,
          notes,
          starred,
          session_id: session?.id, // Include session ID for real-time sync
        },
      });

      logger.info('[EnhancedSavedMessages] Message saved successfully:', result);

      // Show success notification
      showSavedMessage(content, channelName);

      // If connected, publish save notification to session channel
      if (isConnected && session?.nats_channel) {
        await publishMessage(session.nats_channel, {
          id: `save_${messageId}`,
          type: 'saved_message',
          action: 'created',
          content: `Saved message from ${senderNickname} in ${channelName}`,
          timestamp: new Date().toISOString(),
          data: result.data || result,
        });
      }
    } catch (error) {
      logger.error('[EnhancedSavedMessages] Failed to save message:', error);
      showSaveError(error instanceof Error ? error.message : 'Unknown error occurred');
      throw error;
    }
  }, [savedMessages, session, isConnected, publishMessage]);

  // Unsave a message with NATS integration
  const unsaveMessage = useCallback(async (savedMessageId: string) => {
    try {
      // Call API to unsave message
      await apiRequest({
        method: 'DELETE',
        path: `/messages/save/${savedMessageId}`,
      });

      // Update local state
      setSavedMessages(prev => prev.filter(m => m.id !== savedMessageId));

      // If connected, publish unsave notification to session channel
      if (isConnected && session?.nats_channel) {
        await publishMessage(session.nats_channel, {
          id: `unsave_${savedMessageId}`,
          type: 'saved_message',
          action: 'deleted',
          content: `Removed saved message`,
          timestamp: new Date().toISOString(),
          data: { id: savedMessageId },
        });
      }

      logger.info('[EnhancedSavedMessages] Message unsaved successfully:', savedMessageId);

      // Show unsave notification
      const unsavedMessage = savedMessages.find(m => m.id === savedMessageId);
      if (unsavedMessage) {
        showUnsavedMessage(unsavedMessage.content);
      }
    } catch (error) {
      logger.error('[EnhancedSavedMessages] Failed to unsave message:', error);
      throw error;
    }
  }, [session, isConnected, publishMessage]);

  // Update a saved message
  const updateSavedMessage = useCallback(async (savedMessageId: string, updates: { category?: string; notes?: string; starred?: boolean }) => {
    try {
      // Call API to update message
      await apiRequest({
        method: 'PATCH',
        path: `/messages/save/${savedMessageId}`,
        body: updates,
      });

      // Update local state
      setSavedMessages(prev => prev.map(m =>
        m.id === savedMessageId
          ? { ...m, ...updates, updated: new Date().toISOString() }
          : m
      ));

      // If connected, publish update notification to session channel
      if (isConnected && session?.nats_channel) {
        await publishMessage(session.nats_channel, {
          id: `update_${savedMessageId}`,
          type: 'saved_message',
          action: 'updated',
          content: `Updated saved message`,
          timestamp: new Date().toISOString(),
          data: { id: savedMessageId, ...updates },
        });
      }

      logger.info('[EnhancedSavedMessages] Message updated successfully:', savedMessageId);
    } catch (error) {
      logger.error('[EnhancedSavedMessages] Failed to update saved message:', error);
      throw error;
    }
  }, [session, isConnected, publishMessage]);

  // Helper functions
  const getSavedMessage = useCallback((savedMessageId: string): SavedMessage | undefined => {
    return savedMessages.find(m => m.id === savedMessageId);
  }, [savedMessages]);

  const isMessageSaved = useCallback((messageId: string): boolean => {
    return savedMessages.some(m => m.messageId === messageId);
  }, [savedMessages]);

  const searchSavedMessages = useCallback((query: string): SavedMessage[] => {
    const lowerQuery = query.toLowerCase();
    return savedMessages.filter(msg =>
      msg.content.toLowerCase().includes(lowerQuery) ||
      msg.channelName.toLowerCase().includes(lowerQuery) ||
      msg.senderNickname.toLowerCase().includes(lowerQuery) ||
      (msg.category && msg.category.toLowerCase().includes(lowerQuery)) ||
      (msg.notes && msg.notes.toLowerCase().includes(lowerQuery))
    );
  }, [savedMessages]);

  const exportSavedMessages = useCallback((messageIds: string[], format: 'json' | 'csv' = 'json') => {
    try {
      const messagesToExport = messageIds.length > 0
        ? savedMessages.filter(m => messageIds.includes(m.id))
        : savedMessages;

      let content: string;
      let filename: string;
      let mimeType: string;

      if (format === 'json') {
        content = JSON.stringify(messagesToExport, null, 2);
        filename = `saved_messages_${new Date().toISOString().split('T')[0]}.json`;
        mimeType = 'application/json';
      } else {
        // CSV format
        const headers = ['ID', 'Message ID', 'Channel', 'Sender', 'Content', 'Category', 'Notes', 'Starred', 'Saved At'];
        const csvRows = [
          headers.join(','),
          ...messagesToExport.map(msg => [
            msg.id,
            msg.messageId,
            msg.channelName,
            msg.senderNickname,
            `"${msg.content.replace(/"/g, '""')}"`, // Escape quotes in CSV
            msg.category || '',
            msg.notes || '',
            msg.starred,
            msg.savedAt
          ].join(','))
        ];
        content = csvRows.join('\n');
        filename = `saved_messages_${new Date().toISOString().split('T')[0]}.csv`;
        mimeType = 'text/csv';
      }

      // Create download
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      logger.info('[EnhancedSavedMessages] Exported saved messages:', messagesToExport.length, 'format:', format);
    } catch (error) {
      logger.error('[EnhancedSavedMessages] Failed to export saved messages:', error);
    }
  }, [savedMessages]);

  const contextValue: EnhancedSavedMessageContextType = {
    savedMessages,
    isLoading,
    isConnected,
    saveMessage,
    unsaveMessage,
    updateSavedMessage,
    getSavedMessage,
    isMessageSaved,
    searchSavedMessages,
    syncWithSession,
    exportSavedMessages,
    connectionStatus,
    lastSyncTime,
  };

  return (
    <EnhancedSavedMessageContext.Provider value={contextValue}>
      {children}
    </EnhancedSavedMessageContext.Provider>
  );
}

export function useEnhancedSavedMessages() {
  const context = useContext(EnhancedSavedMessageContext);
  if (context === undefined) {
    throw new Error('useEnhancedSavedMessages must be used within an EnhancedSavedMessageProvider');
  }
  return context;
}