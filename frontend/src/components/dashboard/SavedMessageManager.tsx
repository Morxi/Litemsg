import { useCryptoAuth } from '@/hooks/use-crypto-auth';
import { logger } from '@/lib/logger';
import {
  convertToLegacyFormat,
  deleteSavedMessageWithSDK,
  getSavedMessagesWithSDK,
  type SavedMessageRecord
} from '@/lib/savedMessagesSDK';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

// Type compatibility
type SavedMessage = ReturnType<typeof convertToLegacyFormat>;

interface SavedMessageContextType {
  savedMessages: SavedMessage[];
  isLoading: boolean;
  saveMessage: (messageId: string, channelId: string, channelName: string, senderNickname: string, senderPubkey: string | null, content?: string, messageType?: string, originalTimestamp?: string, attachments?: Array<any>, category?: string, notes?: string, starred?: boolean) => Promise<void>;
  unsaveMessage: (savedMessageId: string) => Promise<void>;
  updateSavedMessage: (savedMessageId: string, updates: { category?: string; notes?: string; starred?: boolean }) => Promise<void>;
  getSavedMessage: (savedMessageId: string) => SavedMessage | undefined;
  isMessageSaved: (messageId: string) => boolean;
  searchSavedMessages: (query: string) => SavedMessage[];
  exportSavedMessages: (messageIds: string[]) => void;
}

const SavedMessageContext = createContext<SavedMessageContextType | undefined>(undefined);

interface SavedMessageProviderProps {
  children: ReactNode;
}

export function SavedMessageProvider({ children }: SavedMessageProviderProps) {
  const { isAuthenticated } = useCryptoAuth();

  const [savedMessages, setSavedMessages] = useState<SavedMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Load saved messages using PocketBase SDK
  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    const loadSavedMessages = async () => {
      try {
        setIsLoading(true);
        // Use PocketBase SDK to fetch saved messages
        const response = await getSavedMessagesWithSDK({ limit: 100, sortBy: 'updated' });

        // Convert SDK response to SavedMessage format for compatibility
        const savedMessagesList: SavedMessage[] = response.items.map((record: SavedMessageRecord) =>
          convertToLegacyFormat(record)
        );

        setSavedMessages(savedMessagesList);
        setIsLoading(false);
        logger.info('Loaded saved messages via PocketBase SDK:', savedMessagesList.length);
      } catch (err) {
        logger.error('Failed to load saved messages via PocketBase SDK:', err);
        setIsLoading(false);
      }
    };

    loadSavedMessages();

    // Set up polling for updates
    const interval = setInterval(loadSavedMessages, 30000); // Poll every 30 seconds

    return () => {
      clearInterval(interval);
    };
  }, [isAuthenticated]);

  const saveMessage = useCallback(async (
    messageId: string,
    _channelId: string,
    _channelName: string,
    _senderNickname: string,
    _senderPubkey: string | null,
    _content?: string,
    _messageType?: string,
    _originalTimestamp?: string,
    _attachments?: Array<any>,
    _category?: string,
    _notes?: string,
    _starred?: boolean
  ) => {
    try {
      // Check if message is already saved
      if (savedMessages.some(msg => msg.messageId === messageId)) {
        logger.warn('Message already saved:', messageId);
        return;
      }

      logger.info('saveMessage function called but simplified - would save via backend API');
      // This function would need to be implemented with backend API calls if needed

    } catch (error) {
      logger.error('Failed to save message:', error);
      if (error instanceof Error) {
        toast.error('Failed to save message, Maybe Network or Permission Error');
      }
    }
  }, [savedMessages]);

  const unsaveMessage = useCallback(async (savedMessageId: string) => {
    try {
      // Delete using PocketBase SDK
      await deleteSavedMessageWithSDK(savedMessageId);
      logger.info('Message deleted successfully via PocketBase SDK:', savedMessageId);

      // Update local state
      setSavedMessages(prev => prev.filter(m => m.id !== savedMessageId));
    } catch (error) {
      logger.error('Failed to unsave message:', error);
      toast.error('Failed to unsave message - please try again');
    }
  }, []);

  const updateSavedMessage = useCallback(async (savedMessageId: string, updates: { category?: string; notes?: string; starred?: boolean }) => {
    try {
      // Note: This would need an API endpoint for updating saved messages
      // For now, we'll just update the local state
      setSavedMessages(prev => prev.map(m =>
        m.id === savedMessageId
          ? { ...m, ...updates, updated: new Date().toISOString() }
          : m
      ));

      logger.info('Message updated successfully:', savedMessageId);
    } catch (error) {
      logger.error('Failed to update saved message:', error);
    }
  }, []);

  const getSavedMessageFromContext = useCallback((savedMessageId: string): SavedMessage | undefined => {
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

  const exportSavedMessages = useCallback((messageIds: string[]) => {
    const messagesToExport = savedMessages.filter(m => messageIds.includes(m.id));
    const exportData = {
      exportDate: new Date().toISOString(),
      messageCount: messagesToExport.length,
      messages: messagesToExport
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `saved_messages_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    logger.info(`Exported ${messagesToExport.length} saved message(s)`);
  }, [savedMessages]);

  const contextValue: SavedMessageContextType = {
    savedMessages,
    isLoading,
    saveMessage,
    unsaveMessage,
    updateSavedMessage,
    getSavedMessage: getSavedMessageFromContext,
    isMessageSaved,
    searchSavedMessages,
    exportSavedMessages,
  };

  
  return (
    <SavedMessageContext.Provider value={contextValue}>
      {children}
    </SavedMessageContext.Provider>
  );
}

export function useSavedMessages() {
  const context = useContext(SavedMessageContext);
  if (context === undefined) {
    throw new Error('useSavedMessages must be used within a SavedMessageProvider');
  }
  return context;
}

// Component to save/unsave a message with button
interface SaveMessageButtonProps {
  messageId: string;
  channelId: string;
  channelName: string;
  senderNickname: string;
  senderPubkey: string | null;
  content?: string;
  messageType?: string;
  originalTimestamp?: string;
  attachments?: Array<any>;
  className?: string;
  variant?: 'button' | 'icon';
}

export function SaveMessageButton({
  messageId,
  channelId,
  channelName,
  senderNickname,
  senderPubkey,
  content,
  messageType,
  originalTimestamp,
  attachments,
  className = '',
  variant = 'button'
}: SaveMessageButtonProps) {
  const { saveMessage, unsaveMessage, isMessageSaved, savedMessages } = useSavedMessages();
  const [isProcessing, setIsProcessing] = useState(false);

  const isSaved = isMessageSaved(messageId);

  const handleToggleSave = useCallback(async () => {
    if (isProcessing) return;

    setIsProcessing(true);
    try {
      if (isSaved) {
        // Find the saved message by messageId
        const savedMessage = savedMessages.find(m => m.messageId === messageId);
        if (savedMessage) {
          await unsaveMessage(savedMessage.id);
        }
      } else {
        await saveMessage(
          messageId,
          channelId,
          channelName,
          senderNickname,
          senderPubkey,
          content,
          messageType,
          originalTimestamp,
          attachments
        );
      }
    } finally {
      setIsProcessing(false);
    }
  }, [isSaved, isProcessing, saveMessage, unsaveMessage, savedMessages, messageId, channelId, channelName, senderNickname, senderPubkey, content, messageType, originalTimestamp, attachments]);

  if (variant === 'icon') {
    return (
      <button
        onClick={handleToggleSave}
        disabled={isProcessing}
        className={`p-1 rounded transition-colors hover:bg-accent ${isSaved ? 'text-primary' : 'text-muted-foreground'} ${className}`}
        title={isSaved ? 'Remove from saved messages' : 'Save message'}
      >
        <svg className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
        </svg>
      </button>
    );
  }

  return (
    <button
      onClick={handleToggleSave}
      disabled={isProcessing}
      className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs rounded-md transition-colors ${
        isSaved
          ? 'bg-primary text-primary-foreground hover:bg-primary/90'
          : 'bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground'
      } ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
    >
      {isProcessing ? (
        <div className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin" />
      ) : isSaved ? (
        <>
          <svg className="w-3 h-3 fill-current" viewBox="0 0 24 24">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
          </svg>
          Saved
        </>
      ) : (
        <>
          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
          </svg>
          Save
        </>
      )}
    </button>
  );
}