// Saved Messages Hook with NATS Integration
// Manages saved messages with real-time updates via NATS temporary channels

import { useState, useCallback, useEffect, createContext, useContext, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useUserSession } from './useUserSession';
import { apiRequest } from '@/lib/api';
import { logger } from '@/lib/logger';

export interface SavedMessage {
  id: string;
  user_id: string;
  message_id: string;
  channel_id: string;
  channel_name: string;
  content?: string;
  message_type: string;
  sender_nickname: string;
  sender_pubkey: string | null;
  original_timestamp: string;
  attachments: Array<any>;
  category: string;
  notes?: string;
  starred: boolean;
  source_info?: any;
  created_at: string;
  updated_at: string;
}

export interface SaveMessageRequest {
  message_id: string;
  channel_id: string;
  channel_name: string;
  content?: string;
  message_type?: string;
  sender_nickname?: string;
  sender_pubkey?: string | null;
  original_timestamp?: string;
  attachments?: Array<any>;
  category?: string;
  notes?: string;
  starred?: boolean;
  source_info?: any;
}

export interface SavedMessageResponse {
  messages: SavedMessage[];
  total: number;
  page: number;
  per_page: number;
  total_pages: number;
}

interface UseSavedMessagesReturn {
  savedMessages: SavedMessage[];
  isLoading: boolean;
  error: string | null;
  isConnected: boolean;
  connectionStatus: 'connected' | 'connecting' | 'disconnected' | 'error';
  lastSyncTime: Date | null;

  // Message operations
  saveMessage: (messageId: string, channelId: string, channelName: string, senderNickname: string, senderPubkey: string | null, options?: {
    content?: string;
    messageType?: string;
    originalTimestamp?: string;
    attachments?: Array<any>;
    category?: string;
    notes?: string;
    starred?: boolean;
    sourceInfo?: any;
  }) => Promise<SavedMessage | null>;
  unsaveMessage: (savedMessageId: string) => Promise<boolean>;
  updateSavedMessage: (savedMessageId: string, updates: {
    category?: string;
    notes?: string;
    starred?: boolean;
  }) => Promise<boolean>;

  // Query operations
  fetchSavedMessages: (options?: {
    page?: number;
    perPage?: number;
    category?: string;
    starred?: boolean;
    search?: string;
    sortBy?: 'created_at' | 'updated_at' | 'original_timestamp';
    sortOrder?: 'asc' | 'desc';
  }) => Promise<void>;
  getSavedMessage: (savedMessageId: string) => SavedMessage | undefined;
  isMessageSaved: (messageId: string) => boolean;
  searchSavedMessages: (query: string) => SavedMessage[];

  // Session integration
  syncWithSession: () => Promise<void>;
  exportSavedMessages: (messageIds: string[], format?: 'json' | 'csv') => void;

  // Real-time updates
  refresh: () => Promise<void>;

  // User notes functionality
  saveMessageToChannel: (
    content: string,
    contentType?: string,
    title?: string,
    category?: string,
    tags?: string,
    folder?: string,
    sourceInfo?: Record<string, any>
  ) => Promise<any>;
}

const SavedMessagesContext = createContext<UseSavedMessagesReturn | undefined>(undefined);

interface SavedMessagesProviderProps {
  children: ReactNode;
}

export function SavedMessagesProvider({ children }: SavedMessagesProviderProps) {
  const [savedMessages, setSavedMessages] = useState<SavedMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'connecting' | 'disconnected' | 'error'>('disconnected');
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);

  const { subscribeToSessionChannel, unsubscribeFromSessionChannel } = useUserSession();

  // Clear error helper
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // Handle real-time NATS messages
  useEffect(() => {
    // Only try to connect if we have user session functionality available
    if (!subscribeToSessionChannel || !unsubscribeFromSessionChannel) {
      logger.warn('[SavedMessages] User session not available, skipping real-time updates');
      setConnectionStatus('disconnected');
      return;
    }

    const handleRealTimeMessage = (message: any) => {
      logger.log('[SavedMessages] Received real-time message:', message);

      if (message.type === 'saved_message') {
        const data = message.data;

        if (data.action === 'created') {
          // New saved message created
          setSavedMessages(prev => [data.savedMessage, ...prev]);
          toast.success('Message saved successfully', {
            description: `From ${data.savedMessage.channel_name}`,
            position: 'top-right',
          });
        } else if (data.action === 'updated') {
          // Saved message updated
          setSavedMessages(prev =>
            prev.map(msg =>
              msg.id === data.savedMessage.id ? data.savedMessage : msg
            )
          );
        } else if (data.action === 'deleted') {
          // Saved message deleted
          setSavedMessages(prev => prev.filter(msg => msg.id !== data.savedMessageId));
          toast.info('Message unsaved', {
            position: 'top-right',
          });
        }
      }
    };

    // Subscribe to real-time updates
    subscribeToSessionChannel(handleRealTimeMessage).then((success) => {
      if (success) {
        setConnectionStatus('connected');
        logger.log('[SavedMessages] Connected to real-time updates');
      } else {
        setConnectionStatus('error');
        logger.error('[SavedMessages] Failed to connect to real-time updates');
      }
    }).catch((error) => {
      setConnectionStatus('error');
      logger.error('[SavedMessages] Error connecting to real-time updates:', error);
    });

    // Cleanup
    return () => {
      if (unsubscribeFromSessionChannel) {
        unsubscribeFromSessionChannel();
      }
      setConnectionStatus('disconnected');
    };
  }, [subscribeToSessionChannel, unsubscribeFromSessionChannel]);

  // Save a message
  const saveMessage = useCallback(async (
    messageId: string,
    channelId: string,
    channelName: string,
    senderNickname: string,
    senderPubkey: string | null,
    options: {
      content?: string;
      messageType?: string;
      originalTimestamp?: string;
      attachments?: Array<any>;
      category?: string;
      notes?: string;
      starred?: boolean;
      sourceInfo?: any;
    } = {}
  ): Promise<SavedMessage | null> => {
    setIsLoading(true);
    clearError();

    try {
      const request: SaveMessageRequest = {
        message_id: messageId,
        channel_id: channelId,
        channel_name: channelName,
        sender_nickname: senderNickname,
        sender_pubkey: senderPubkey,
        ...options,
      };

      const response = await apiRequest<SavedMessage>({
        method: 'POST',
        path: '/messages/saved',
        body: request,
      });

      // The real-time update will handle adding to state, but we can add it locally for immediate feedback
      setSavedMessages(prev => [response, ...prev]);
      setLastSyncTime(new Date());

      logger.log('[SavedMessages] Saved message:', response.id);
      return response;
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to save message';
      setError(errorMessage);
      logger.error('[SavedMessages] Failed to save message:', err);
      toast.error('Failed to save message', {
        description: errorMessage,
      });
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [clearError]);

  // Unsave a message
  const unsaveMessage = useCallback(async (savedMessageId: string): Promise<boolean> => {
    setIsLoading(true);
    clearError();

    try {
      await apiRequest({
        method: 'DELETE',
        path: `/messages/saved/${savedMessageId}`,
      });

      // Remove from local state immediately
      setSavedMessages(prev => prev.filter(msg => msg.id !== savedMessageId));
      setLastSyncTime(new Date());

      logger.log('[SavedMessages] Unsaved message:', savedMessageId);
      return true;
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to unsave message';
      setError(errorMessage);
      logger.error('[SavedMessages] Failed to unsave message:', err);
      toast.error('Failed to unsave message', {
        description: errorMessage,
      });
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [clearError]);

  // Update a saved message
  const updateSavedMessage = useCallback(async (
    savedMessageId: string,
    updates: {
      category?: string;
      notes?: string;
      starred?: boolean;
    }
  ): Promise<boolean> => {
    setIsLoading(true);
    clearError();

    try {
      const response = await apiRequest<SavedMessage>({
        method: 'PUT',
        path: `/messages/saved/${savedMessageId}`,
        body: updates,
      });

      // Update local state immediately
      setSavedMessages(prev =>
        prev.map(msg =>
          msg.id === savedMessageId ? response : msg
        )
      );
      setLastSyncTime(new Date());

      logger.log('[SavedMessages] Updated saved message:', savedMessageId);
      return true;
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to update saved message';
      setError(errorMessage);
      logger.error('[SavedMessages] Failed to update saved message:', err);
      toast.error('Failed to update saved message', {
        description: errorMessage,
      });
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [clearError]);

  // Fetch saved messages
  const fetchSavedMessages = useCallback(async (options: {
    page?: number;
    perPage?: number;
    category?: string;
    starred?: boolean;
    search?: string;
    sortBy?: 'created_at' | 'updated_at' | 'original_timestamp';
    sortOrder?: 'asc' | 'desc';
  } = {}) => {
    setIsLoading(true);
    clearError();

    try {
      const params = new URLSearchParams();
      if (options.page) params.append('page', options.page.toString());
      if (options.perPage) params.append('per_page', options.perPage.toString());
      if (options.category) params.append('category', options.category);
      if (options.starred !== undefined) params.append('starred', options.starred.toString());
      if (options.search) params.append('search', options.search);
      if (options.sortBy) params.append('sort_by', options.sortBy);
      if (options.sortOrder) params.append('sort_order', options.sortOrder);

      const path = `/messages/saved${params.toString() ? '?' + params.toString() : ''}`;
      const response = await apiRequest<SavedMessageResponse>({
        method: 'GET',
        path,
      });

      // Debug logging to understand the response structure
      logger.log('[SavedMessages] API response:', response);

      // Defensive programming: handle different response structures
      let messages: SavedMessage[] = [];
      if (response && Array.isArray(response.messages)) {
        messages = response.messages;
      } else if (Array.isArray(response)) {
        // Handle case where API returns array directly
        messages = response;
      } else {
        logger.warn('[SavedMessages] Unexpected response structure:', response);
      }

      setSavedMessages(messages);
      setLastSyncTime(new Date());

      logger.log('[SavedMessages] Fetched saved messages:', messages.length);
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to fetch saved messages';
      setError(errorMessage);
      logger.error('[SavedMessages] Failed to fetch saved messages:', err);
    } finally {
      setIsLoading(false);
    }
  }, [clearError]);

  // Get a specific saved message
  const getSavedMessage = useCallback((savedMessageId: string): SavedMessage | undefined => {
    return savedMessages.find(msg => msg.id === savedMessageId);
  }, [savedMessages]);

  // Check if a message is saved
  const isMessageSaved = useCallback((messageId: string): boolean => {
    return savedMessages.some(msg => msg.message_id === messageId);
  }, [savedMessages]);

  // Search saved messages
  const searchSavedMessages = useCallback((query: string): SavedMessage[] => {
    const lowercaseQuery = query.toLowerCase();
    return savedMessages.filter(msg =>
      msg.content?.toLowerCase().includes(lowercaseQuery) ||
      msg.channel_name.toLowerCase().includes(lowercaseQuery) ||
      msg.sender_nickname.toLowerCase().includes(lowercaseQuery) ||
      msg.category.toLowerCase().includes(lowercaseQuery) ||
      msg.notes?.toLowerCase().includes(lowercaseQuery)
    );
  }, [savedMessages]);

  // Sync with session
  const syncWithSession = useCallback(async (): Promise<void> => {
    await fetchSavedMessages();
    toast.success('Sync complete', {
      description: 'Saved messages synchronized with server',
      position: 'top-right',
    });
  }, [fetchSavedMessages]);

  // Export saved messages
  const exportSavedMessages = useCallback((messageIds: string[], format: 'json' | 'csv' = 'json'): void => {
    const messagesToExport = savedMessages.filter(msg => messageIds.includes(msg.id));

    if (format === 'json') {
      const dataStr = JSON.stringify(messagesToExport, null, 2);
      const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);

      const exportFileDefaultName = `saved-messages-${new Date().toISOString().split('T')[0]}.json`;

      const linkElement = document.createElement('a');
      linkElement.setAttribute('href', dataUri);
      linkElement.setAttribute('download', exportFileDefaultName);
      linkElement.click();
    } else if (format === 'csv') {
      // Simple CSV export
      const headers = ['ID', 'Channel', 'Sender', 'Content', 'Category', 'Created', 'Starred'];
      const rows = messagesToExport.map(msg => [
        msg.id,
        msg.channel_name,
        msg.sender_nickname,
        (msg.content || '').replace(/"/g, '""'), // Escape quotes for CSV
        msg.category,
        msg.created_at,
        msg.starred.toString()
      ]);

      const csvContent = [headers, ...rows]
        .map(row => row.map(cell => `"${cell}"`).join(','))
        .join('\n');

      const dataUri = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csvContent);
      const exportFileDefaultName = `saved-messages-${new Date().toISOString().split('T')[0]}.csv`;

      const linkElement = document.createElement('a');
      linkElement.setAttribute('href', dataUri);
      linkElement.setAttribute('download', exportFileDefaultName);
      linkElement.click();
    }

    toast.success(`Exported ${messagesToExport.length} messages`, {
      description: `Format: ${format.toUpperCase()}`,
      position: 'top-right',
    });

    logger.log('[SavedMessages] Exported messages:', messagesToExport.length, 'format:', format);
  }, [savedMessages]);

  // Save a user message/note (different from saving existing chat messages)
  const saveMessageToChannel = useCallback(async (
    content: string,
    contentType: string = 'text',
    title?: string,
    category?: string,
    tags?: string,
    folder?: string,
    sourceInfo?: Record<string, any>
  ) => {
    try {
      const requestBody: any = {
        content: content,
        contentType: contentType,
      };

      if (title) {
        requestBody.title = title;
      }
      if (category) {
        requestBody.category = category;
      }
      if (tags) {
        requestBody.tags = tags;
      }
      if (folder) {
        requestBody.folder = folder;
      }
      if (sourceInfo) {
        requestBody.sourceInfo = sourceInfo;
      }

      const response = await apiRequest({
        method: 'POST',
        path: '/messages/save',
        body: requestBody,
      });

      logger.info('Message saved successfully:', response);
      return response;
    } catch (error) {
      logger.error('Failed to save message:', error);
      throw error;
    }
  }, []);

  // Refresh saved messages
  const refresh = useCallback(async (): Promise<void> => {
    await fetchSavedMessages();
  }, [fetchSavedMessages]);

  // Initial load
  useEffect(() => {
    fetchSavedMessages();
  }, [fetchSavedMessages]);

  const value: UseSavedMessagesReturn = {
    savedMessages,
    isLoading,
    error,
    isConnected: connectionStatus === 'connected',
    connectionStatus,
    lastSyncTime,

    // Message operations
    saveMessage,
    unsaveMessage,
    updateSavedMessage,

    // Query operations
    fetchSavedMessages,
    getSavedMessage,
    isMessageSaved,
    searchSavedMessages,

    // Session integration
    syncWithSession,
    exportSavedMessages,

    // Real-time updates
    refresh,

    // User notes functionality
    saveMessageToChannel,
  };

  return (
    <SavedMessagesContext.Provider value={value}>
      {children}
    </SavedMessagesContext.Provider>
  );
}

export const useSavedMessages = (): UseSavedMessagesReturn => {
  const context = useContext(SavedMessagesContext);
  if (context === undefined) {
    throw new Error('useSavedMessages must be used within a SavedMessagesProvider');
  }
  return context;
};