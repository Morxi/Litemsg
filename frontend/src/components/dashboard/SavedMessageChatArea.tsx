import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useCryptoAuth } from '@/hooks/use-crypto-auth';
import { logger } from '@/lib/logger';
import {
  saveMessageWithSDK,
  getSavedMessagesWithSDK,
  deleteSavedMessageWithSDK,
  convertToLegacyFormat,
  type SavedMessageRecord
} from '@/lib/savedMessagesSDK';

// Type compatibility
type SavedMessage = ReturnType<typeof convertToLegacyFormat>;
import { UserAvatar } from '@/components/UserAvatar';
import { UserBadge } from '@/components/UserBadge';
import {
  Search,
  Filter,
  Tag,
  Bookmark,
  ChevronDown,
  Trash2,
  Send,
  CheckCircle2,
  Star
} from 'lucide-react';
import type { FormEvent } from 'react';

interface SavedMessageChatAreaProps {
  selectedChannel: string;
}

export default function SavedMessageChatArea({
  selectedChannel,
}: SavedMessageChatAreaProps) {
  // Only render when saved-messages is selected
  if (selectedChannel !== "saved-messages") {
    return null;
  }

  const { isAuthenticated } = useCryptoAuth();
  const [messages, setMessages] = useState<SavedMessage[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [messageInput, setMessageInput] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [showFilters, setShowFilters] = useState(false);
  const [category, setCategory] = useState<string>('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [messageType] = useState<string>('all');
  const [dateRange, setDateRange] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [sortBy, setSortBy] = useState<'saved_at' | 'category' | 'starred'>('saved_at');
  const [isSaving, setIsSaving] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Filter and sort messages
  const filteredMessages = messages.filter(msg => {
    // Filter by search term
    if (searchTerm) {
      const lowerSearch = searchTerm.toLowerCase();
      if (!msg.content.toLowerCase().includes(lowerSearch) &&
          !msg.channelName.toLowerCase().includes(lowerSearch) &&
          !msg.senderNickname.toLowerCase().includes(lowerSearch) &&
          !(msg.category && msg.category.toLowerCase().includes(lowerSearch)) &&
          !(msg.notes && msg.notes.toLowerCase().includes(lowerSearch))) {
        return false;
      }
    }

    // Filter by category
    if (category !== 'all' && msg.category !== category) {
      return false;
    }

    // Filter by starred only
    if (starredOnly && !msg.starred) {
      return false;
    }

    // Filter by message type
    if (messageType !== 'all' && msg.messageType !== messageType) {
      return false;
    }

    // Filter by date range
    if (dateRange !== 'all') {
      const now = new Date();
      const msgDate = new Date(msg.savedAt);

      switch (dateRange) {
        case 'today':
          if (msgDate.toDateString() !== now.toDateString()) return false;
          break;
        case 'week':
          const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          if (msgDate < weekAgo) return false;
          break;
        case 'month':
          const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          if (msgDate < monthAgo) return false;
          break;
      }
    }

    return true;
  }).sort((a, b) => {
    switch (sortBy) {
      case 'saved_at':
        return new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime(); // Newest first
      case 'category':
        const aCat = a.category || '';
        const bCat = b.category || '';
        return aCat.localeCompare(bCat);
      case 'starred':
        return (b.starred ? 1 : 0) - (a.starred ? 1 : 0);
      default:
        return 0;
    }
  });

  // Auto scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Load saved messages using PocketBase SDK
  useEffect(() => {
    if (!isAuthenticated) {
        return;
    }

    // Create AbortController for request cancellation
    const abortController = new AbortController();

    const loadSavedMessagesWithCancel = async () => {
      try {
        setIsLoading(true);

        // Use PocketBase SDK to fetch saved messages with abort signal
        const filter: any = {
          limit: 100,
          sortBy: 'updated'
        };
        if (category !== 'all') {
          filter.category = category;
        }
        const response = await getSavedMessagesWithSDK(filter, abortController.signal);

        // Only update state if request wasn't cancelled
        if (!abortController.signal.aborted) {
          // Convert SDK response to SavedMessage format for compatibility
          const savedMessages: SavedMessage[] = response.items.map((record: SavedMessageRecord) =>
            convertToLegacyFormat(record)
          );

          setMessages(savedMessages);
          logger.info('Loaded saved messages via PocketBase SDK:', savedMessages.length);
        }
        setIsLoading(false);
      } catch (error) {
        // Don't log error if it was cancelled
        if (!abortController.signal.aborted) {
          logger.error('Failed to load saved messages via PocketBase SDK:', error);
        }
        setIsLoading(false);
      }
    };

    loadSavedMessagesWithCancel();

    // Set up polling for updates
    const interval = setInterval(loadSavedMessagesWithCancel, 30000); // Poll every 30 seconds

    return () => {
      clearInterval(interval);
      abortController.abort(); // Cancel any ongoing requests
    };
  }, [isAuthenticated, category]);

  
  const handleSendMessage = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!messageInput.trim() || isSaving) return;

    try {
      setIsSaving(true);

      // Save using PocketBase SDK
      const saveRequest: any = {
        content: messageInput.trim(),
        contentType: 'text',
        category: 'note',
        sourceInfo: {
          source: 'user_input',
          savedAt: new Date().toISOString(),
          savedFrom: 'Saved Messages Chat'
        }
      };

      const savedMessage = await saveMessageWithSDK(saveRequest);
      logger.info('Message saved via PocketBase SDK:', savedMessage.id);

      // Convert to legacy format and add to local state
      const legacyMessage = convertToLegacyFormat(savedMessage);
      setMessages(prev => [legacyMessage, ...prev]);

      setMessageInput('');

    } catch (error) {
      logger.error('Failed to save message:', error);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSavedMessage = async (messageId: string) => {
    try {
      // Delete using PocketBase SDK
      await deleteSavedMessageWithSDK(messageId);
      logger.info('Message deleted successfully via PocketBase SDK:', messageId);

      // Update local state
      setMessages(prev => prev.filter(m => m.id !== messageId));
    } catch (error) {
      logger.error('Failed to delete saved message:', error);
    }
  };

  
  
  const formatTimestamp = (timestamp: string | null | undefined) => {
    if (!timestamp) {
      return 'No date';
    }

    try {
      const date = new Date(timestamp);
      if (isNaN(date.getTime())) {
        logger.warn('Invalid timestamp format:', timestamp);
        return 'Invalid date';
      }
      return date.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (error) {
      logger.error('Error formatting timestamp:', timestamp, error);
      return 'Invalid date';
    }
  };

  const formatTime = (timestamp: string | null | undefined) => {
    if (!timestamp) {
      return 'No time';
    }

    try {
      const date = new Date(timestamp);
      if (isNaN(date.getTime())) {
        logger.warn('Invalid time format:', timestamp);
        return 'Unknown';
      }
      return date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (error) {
      logger.error('Error formatting time:', timestamp, error);
      return 'Invalid';
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-background h-full">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b bg-background">
        <div className="flex items-center gap-3">
          <div>
            <p className="text-sm text-muted-foreground">
              {filteredMessages.length} message{filteredMessages.length !== 1 ? 's' : ''} saved
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowFilters(!showFilters)}
          >
            <Filter className="h-4 w-4 mr-1" />
            Filters
            <ChevronDown className={`h-3 w-3 ml-1 transition-transform ${showFilters ? 'rotate-180' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Filters */}
      {showFilters && (
        <div className="p-4 border-b bg-muted/30 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search saved messages..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-3 py-2 border rounded-md bg-background"
            >
              <option value="all">All Categories</option>
              <option value="work">Work</option>
              <option value="personal">Personal</option>
              <option value="important">Important</option>
            </select>

            <label className="flex items-center gap-2 px-3 py-2 border rounded-md bg-background cursor-pointer">
              <input
                type="checkbox"
                checked={starredOnly}
                onChange={(e) => setStarredOnly(e.target.checked)}
                className="rounded"
              />
              <span className="text-sm">Starred only</span>
            </label>

            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as any)}
              className="px-3 py-2 border rounded-md bg-background"
            >
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-2 border rounded-md bg-background"
            >
              <option value="saved_at">Sort by Date</option>
              <option value="category">Sort by Category</option>
              <option value="starred">Starred First</option>
            </select>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <div className="text-sm text-muted-foreground">Loading saved messages...</div>
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12">
            <Bookmark className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">No saved messages</h3>
            <p className="text-muted-foreground text-center max-w-md">
              {searchTerm || messageType !== 'all' || dateRange !== 'all'
                ? 'No messages match your current filters.'
                : 'Right-click on messages in other channels and select "Save to Saved Messages" to save them here.'}
            </p>
          </div>
        ) : (
          <>
            {filteredMessages.map((message) => (
              <div
                key={message.id}
                className="flex items-start gap-3 group"
                              >
                <UserAvatar name={message.senderNickname}>
                  <div className="absolute -bottom-1 -right-1 bg-background rounded-full p-0.5">
                    <CheckCircle2 className="h-3 w-3 text-green-500 fill-green-500/20" />
                  </div>
                </UserAvatar>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2 mb-1 relative">
                    <span className="text-foreground font-semibold text-sm flex items-center gap-1">
                      {message.senderNickname}
                      <UserBadge isAdmin={false} isVerified={!!message.senderPubkey} verifiedVariant="shield" />
                    </span>

                    <span className="text-muted-foreground text-xs group-hover:hidden">
                      {formatTime(message.savedAt)}
                    </span>

                    <span className="hidden group-hover:flex items-center gap-2 text-xs text-muted-foreground">
                      <span>{message.channelName}</span>
                      <span>Saved: {formatTimestamp(message.savedAt)}</span>
                      {message.originalTimestamp && message.originalTimestamp !== message.savedAt && (
                        <span>Original: {formatTimestamp(message.originalTimestamp)}</span>
                      )}
                    </span>
                  </div>

                  {(message.category || message.starred) && (
                    <div className="flex items-center gap-2 mb-2">
                      {message.category && (
                        <Badge variant="secondary" className="text-xs">
                          <Tag className="h-3 w-3 mr-1" />
                          {message.category}
                        </Badge>
                      )}
                      {message.starred && (
                        <Badge variant="outline" className="text-xs text-yellow-600 border-yellow-600">
                          <Star className="h-3 w-3 mr-1" />
                          Starred
                        </Badge>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="opacity-0 group-hover:opacity-100 transition-opacity h-6 w-6 p-0 ml-auto"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSavedMessage(message.id);
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  )}

                  <div className="text-foreground text-sm break-words">
                    <p className="whitespace-pre-wrap">{message.content}</p>
                  </div>

                  {/* Show notes if available */}
                  {message.notes && (
                    <div className="mt-2 text-xs text-muted-foreground italic bg-muted/30 p-2 rounded">
                      Note: {message.notes}
                    </div>
                  )}
                </div>

                {/* Delete button - always show on hover */}
                <div className="flex-shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="opacity-0 group-hover:opacity-100 transition-opacity h-6 w-6 p-0"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSavedMessage(message.id);
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Message Input */}
      <div className="p-4 border-t bg-background">
        <form onSubmit={handleSendMessage} className="flex gap-2">
          <Input
            value={messageInput}
            onChange={(e) => setMessageInput(e.target.value)}
            placeholder="Add a note to your saved messages..."
            className="flex-1"
            disabled={isSaving}
          />
          <Button
            type="submit"
            disabled={!messageInput.trim() || isSaving}
          >
            {isSaving ? (
              <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </Button>
        </form>
      </div>
    </div>
  );
}