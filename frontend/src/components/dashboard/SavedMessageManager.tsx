import { useState, useCallback, useEffect, createContext, useContext, type ReactNode } from 'react';
import { useNatsClient, type SavedMessage } from '@/hooks/useNatsClient';
import { logger } from '@/lib/logger';

interface SavedMessageContextType {
  savedMessages: SavedMessage[];
  isLoading: boolean;
  saveMessage: (messageId: string, channelId: string, content: string, messageType: string, originalTimestamp: string, channelName: string, sender: string, tags?: string[]) => Promise<void>;
  unsaveMessage: (savedMessageId: string) => Promise<void>;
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
  const { subscribeToSavedMessages, unsubscribeFromSavedMessages } = useNatsClient();

  const [savedMessages, setSavedMessages] = useState<SavedMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Subscribe to saved messages updates
  useEffect(() => {
    setIsLoading(true);

    const handleSavedMessage = (message: SavedMessage) => {
      setSavedMessages(prev => {
        const existingIndex = prev.findIndex(m => m.id === message.id);
        if (existingIndex >= 0) {
          const updated = [...prev];
          updated[existingIndex] = message;
          return updated;
        }
        return [message, ...prev];
      });
      setIsLoading(false);
    };

    const handleSavedMessageDeleted = (messageId: string) => {
      setSavedMessages(prev => prev.filter(m => m.id !== messageId));
    };

    subscribeToSavedMessages(handleSavedMessage, handleSavedMessageDeleted);

    return () => {
      unsubscribeFromSavedMessages();
    };
  }, [subscribeToSavedMessages, unsubscribeFromSavedMessages]);

  const saveMessage = useCallback(async (
    messageId: string,
    channelId: string,
    content: string,
    messageType: string,
    originalTimestamp: string,
    channelName: string,
    sender: string,
    tags?: string[]
  ) => {
    try {
      // Check if message is already saved
      if (savedMessages.some(msg => msg.messageId === messageId)) {
        logger.warn('Message already saved:', messageId);
        return;
      }

      // Call API to save message
      const response = await fetch('/api/messages/save', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messageId,
          channelId,
          content,
          messageType,
          originalTimestamp,
          channelName,
          sender,
          tags: tags || [],
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to save message');
      }

      const result = await response.json();

      logger.info('Message saved successfully:', result);
    } catch (error) {
      logger.error('Failed to save message:', error);
    }
  }, [savedMessages]);

  const unsaveMessage = useCallback(async (savedMessageId: string) => {
    try {
      // Call API to unsave message
      const response = await fetch(`/api/messages/save/${savedMessageId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Failed to unsave message');
      }

      // Update local state
      setSavedMessages(prev => prev.filter(m => m.id !== savedMessageId));

      logger.info('Message unsaved successfully:', savedMessageId);
    } catch (error) {
      logger.error('Failed to unsave message:', error);
    }
  }, []);

  const unsaveMessageByMessageId = useCallback(async (messageId: string) => {
    try {
      // Find the saved message by messageId
      const savedMessage = savedMessages.find(m => m.messageId === messageId);
      if (!savedMessage) {
        logger.warn('Saved message not found for messageId:', messageId);
        return;
      }

      // Call API to unsave message
      const response = await fetch(`/api/messages/save/${savedMessage.id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Failed to unsave message');
      }

      // Update local state
      setSavedMessages(prev => prev.filter(m => m.id !== savedMessage.id));

      logger.info('Message unsaved successfully:', savedMessage.id);
    } catch (error) {
      logger.error('Failed to unsave message:', error);
    }
  }, [savedMessages]);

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
      msg.sender.toLowerCase().includes(lowerQuery) ||
      msg.tags?.some(tag => tag.toLowerCase().includes(lowerQuery))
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
  content: string;
  messageType: string;
  originalTimestamp: string;
  channelName: string;
  sender: string;
  tags?: string[];
  className?: string;
  variant?: 'button' | 'icon';
}

export function SaveMessageButton({
  messageId,
  channelId,
  content,
  messageType,
  originalTimestamp,
  channelName,
  sender,
  tags,
  className = '',
  variant = 'button'
}: SaveMessageButtonProps) {
  const { saveMessage, unsaveMessage, getSavedMessage, isMessageSaved, savedMessages } = useSavedMessages();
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
          content,
          messageType,
          originalTimestamp,
          channelName,
          sender,
          tags
        );
      }
    } finally {
      setIsProcessing(false);
    }
  }, [isSaved, isProcessing, saveMessage, unsaveMessage, savedMessages, messageId, channelId, content, messageType, originalTimestamp, channelName, sender, tags]);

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