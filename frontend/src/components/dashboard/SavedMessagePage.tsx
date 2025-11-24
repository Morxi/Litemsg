import { useState, useEffect, useMemo, useCallback } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useNatsClient, type SavedMessage } from '@/hooks/useNatsClient';
import { logger } from '@/lib/logger';
import {
  Search,
  Filter,
  Calendar,
  Tag,
  Trash2,
  Share,
  Bookmark,
  Image as ImageIcon,
  File,
  Archive,
  X,
  ChevronDown,
  Plus,
  MessageSquare,
  Clock
} from 'lucide-react';

interface SavedMessageGroup {
  id: string;
  name: string;
  description?: string;
  color?: string;
  createdAt: string;
  messageCount: number;
}

interface SavedMessagePageProps {
  onBack?: () => void;
}

export default function SavedMessagePage({ onBack }: SavedMessagePageProps) {
  const { subscribeToSavedMessages, unsubscribeFromSavedMessages } = useNatsClient();

  // State
  const [savedMessages, setSavedMessages] = useState<SavedMessage[]>([]);
  const [groups, setGroups] = useState<SavedMessageGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMessages, setSelectedMessages] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [showFilters, setShowFilters] = useState(false);
  const [messageType, setMessageType] = useState<string>('all');
  const [dateRange, setDateRange] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [sortBy, setSortBy] = useState<'date' | 'content'>('date');
  const [showNewGroupDialog, setShowNewGroupDialog] = useState(false);

  // Filter and sort messages
  const filteredMessages = useMemo(() => {
    let filtered = savedMessages;

    // Filter by group
    if (selectedGroup) {
      filtered = filtered.filter(msg => msg.groupId === selectedGroup);
    }

    // Filter by search term
    if (searchTerm) {
      filtered = filtered.filter(msg =>
        msg.content.toLowerCase().includes(searchTerm.toLowerCase()) ||
        msg.tags?.some(tag => tag.toLowerCase().includes(searchTerm.toLowerCase()))
      );
    }

    // Filter by message type
    if (messageType !== 'all') {
      filtered = filtered.filter(msg => msg.messageType === messageType);
    }

    // Filter by date range
    const now = new Date();
    if (dateRange === 'today') {
      filtered = filtered.filter(msg => {
        const msgDate = new Date(msg.savedAt);
        return msgDate.toDateString() === now.toDateString();
      });
    } else if (dateRange === 'week') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      filtered = filtered.filter(msg => new Date(msg.savedAt) >= weekAgo);
    } else if (dateRange === 'month') {
      const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      filtered = filtered.filter(msg => new Date(msg.savedAt) >= monthAgo);
    }

    // Sort messages
    filtered.sort((a, b) => {
      if (sortBy === 'date') {
        return new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime();
      } else {
        return a.content.localeCompare(b.content);
      }
    });

    return filtered;
  }, [savedMessages, selectedGroup, searchTerm, messageType, dateRange, sortBy]);

  // Subscribe to saved messages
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

    // Load initial groups
    loadGroups();

    return () => {
      unsubscribeFromSavedMessages();
    };
  }, [subscribeToSavedMessages, unsubscribeFromSavedMessages]);

  const loadGroups = async () => {
    try {
      // Load groups from local storage or API
      const savedGroups = localStorage.getItem('savedMessageGroups');
      if (savedGroups) {
        setGroups(JSON.parse(savedGroups));
      }
    } catch (error) {
      logger.error('Failed to load saved message groups:', error);
    }
  };

  const saveGroups = useCallback((newGroups: SavedMessageGroup[]) => {
    setGroups(newGroups);
    localStorage.setItem('savedMessageGroups', JSON.stringify(newGroups));
  }, []);

  const createGroup = useCallback((name: string, description?: string, color?: string) => {
    const newGroup: SavedMessageGroup = {
      id: `group_${Date.now()}`,
      name,
      description,
      color: color || '#3b82f6',
      createdAt: new Date().toISOString(),
      messageCount: 0
    };

    saveGroups([...groups, newGroup]);
    return newGroup;
  }, [groups, saveGroups]);

  const deleteGroup = useCallback((groupId: string) => {
    const updatedGroups = groups.filter(g => g.id !== groupId);
    saveGroups(updatedGroups);

    // Remove group from messages
    setSavedMessages(prev => prev.map(msg =>
      msg.groupId === groupId ? { ...msg, groupId: null } : msg
    ));
  }, [groups, saveGroups]);

  const addToGroup = useCallback((messageIds: string[], groupId: string) => {
    setSavedMessages(prev => prev.map(msg =>
      messageIds.includes(msg.id) ? { ...msg, groupId } : msg
    ));

    // Update group message count
    setGroups(prev => prev.map(g =>
      g.id === groupId
        ? { ...g, messageCount: g.messageCount + messageIds.length }
        : g
    ));
  }, []);

  const removeFromGroup = useCallback((messageIds: string[]) => {
    const groupIdToCount = new Map<string, number>();

    setSavedMessages(prev => prev.map(msg => {
      if (messageIds.includes(msg.id) && msg.groupId) {
        groupIdToCount.set(msg.groupId, (groupIdToCount.get(msg.groupId) || 0) + 1);
        return { ...msg, groupId: null };
      }
      return msg;
    }));

    // Update group message counts
    setGroups(prev => prev.map(g => {
      const count = groupIdToCount.get(g.id) || 0;
      return g.id && count > 0 ? { ...g, messageCount: Math.max(0, g.messageCount - count) } : g;
    }));
  }, []);

  const deleteMessages = useCallback(async (messageIds: string[]) => {
    try {
      // API call to delete messages
      for (const messageId of messageIds) {
        // await deleteSavedMessage(messageId);
        setSavedMessages(prev => prev.filter(m => m.id !== messageId));
      }

      setSelectedMessages(new Set());
      toast({
        title: "Success",
        description: `Deleted ${messageIds.length} saved message(s)`,
      });
    } catch (error) {
      logger.error('Failed to delete saved messages:', error);
      toast({
        title: "Error",
        description: "Failed to delete saved messages",
        variant: "destructive",
      });
    }
  }, [toast]);

  const exportMessages = useCallback((messageIds: string[]) => {
    const messagesToExport = savedMessages.filter(m => messageIds.includes(m.id));
    const exportData = {
      exportDate: new Date().toISOString(),
      messages: messagesToExport
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0]; // yyyy-MM-dd format
    a.download = `saved_messages_${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);

    toast({
      title: "Success",
      description: `Exported ${messageIds.length} saved message(s)`,
    });
  }, [savedMessages, toast]);

  const getMessageIcon = (messageType: string) => {
    switch (messageType) {
      case 'image': return <ImageIcon className="h-4 w-4" />;
      case 'file': return <File className="h-4 w-4" />;
      default: return <MessageSquare className="h-4 w-4" />;
    }
  };

  const getMessageTypeColor = (messageType: string) => {
    switch (messageType) {
      case 'image': return 'bg-green-100 text-green-800 border-green-200';
      case 'file': return 'bg-blue-100 text-blue-800 border-blue-200';
      default: return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b">
        <div className="flex items-center gap-3">
          {onBack && (
            <Button variant="ghost" size="sm" onClick={onBack}>
              <X className="h-4 w-4" />
            </Button>
          )}
          <div>
            <h1 className="text-xl font-semibold flex items-center gap-2">
              <Bookmark className="h-5 w-5" />
              Saved Messages
            </h1>
            <p className="text-sm text-muted-foreground">
              {filteredMessages.length} message{filteredMessages.length !== 1 ? 's' : ''} saved
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {selectedMessages.size > 0 && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => exportMessages(Array.from(selectedMessages))}
              >
                <Share className="h-4 w-4 mr-1" />
                Export ({selectedMessages.size})
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => deleteMessages(Array.from(selectedMessages))}
              >
                <Trash2 className="h-4 w-4 mr-1" />
                Delete ({selectedMessages.size})
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowNewGroupDialog(true)}
          >
            <Plus className="h-4 w-4 mr-1" />
            New Group
          </Button>
        </div>
      </div>

      {/* Filters and Search */}
      <div className="p-4 border-b space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search saved messages..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
          </div>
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

        {showFilters && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={selectedGroup || ''}
              onChange={(e) => setSelectedGroup(e.target.value || null)}
              className="px-3 py-2 border rounded-md bg-background"
            >
              <option value="">All Groups</option>
              {groups.map(group => (
                <option key={group.id} value={group.id}>{group.name}</option>
              ))}
            </select>

            <select
              value={messageType}
              onChange={(e) => setMessageType(e.target.value)}
              className="px-3 py-2 border rounded-md bg-background"
            >
              <option value="all">All Types</option>
              <option value="text">Text</option>
              <option value="image">Images</option>
              <option value="file">Files</option>
            </select>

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
              <option value="date">Sort by Date</option>
              <option value="content">Sort by Content</option>
            </select>
          </div>
        )}
      </div>

      {/* Groups Sidebar */}
      {groups.length > 0 && (
        <div className="flex border-r bg-muted/30">
          <div className="w-64 p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-medium text-sm">Groups</h3>
              <Button variant="ghost" size="sm" onClick={() => setSelectedGroup(null)}>
                <Archive className="h-3 w-3" />
              </Button>
            </div>
            <div className="space-y-1">
              {groups.map(group => (
                <Button
                  key={group.id}
                  variant={selectedGroup === group.id ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => setSelectedGroup(group.id)}
                >
                  <div
                    className="w-2 h-2 rounded-full mr-2"
                    style={{ backgroundColor: group.color }}
                  />
                  <span className="flex-1 text-left">{group.name}</span>
                  <span className="text-xs text-muted-foreground">{group.messageCount}</span>
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Messages List */}
      <ScrollArea className="flex-1">
        <div className="p-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <div className="text-sm text-muted-foreground">Loading saved messages...</div>
            </div>
          ) : filteredMessages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Bookmark className="h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">No saved messages</h3>
              <p className="text-muted-foreground text-center max-w-md">
                {searchTerm || selectedGroup || messageType !== 'all' || dateRange !== 'all'
                  ? 'No messages match your current filters.'
                  : 'Start saving important messages to see them here.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMessages.map((message) => (
                <Card
                  key={message.id}
                  className={`cursor-pointer transition-all ${
                    selectedMessages.has(message.id) ? 'ring-2 ring-primary' : ''
                  }`}
                  onClick={() => {
                    const newSelected = new Set(selectedMessages);
                    if (newSelected.has(message.id)) {
                      newSelected.delete(message.id);
                    } else {
                      newSelected.add(message.id);
                    }
                    setSelectedMessages(newSelected);
                  }}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className={getMessageTypeColor(message.messageType)}>
                            {getMessageIcon(message.messageType)}
                            {message.messageType}
                          </Badge>
                          {message.tags?.map(tag => (
                            <Badge key={tag} variant="secondary" className="text-xs">
                              <Tag className="h-3 w-3 mr-1" />
                              {tag}
                            </Badge>
                          ))}
                          {message.groupId && (
                            <Badge variant="outline" className="text-xs">
                              {groups.find(g => g.id === message.groupId)?.name || 'Unknown Group'}
                            </Badge>
                          )}
                        </div>

                        <p className="text-sm line-clamp-3">{message.content}</p>

                        <div className="flex items-center gap-4 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            {new Date(message.originalTimestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </span>
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            Saved {new Date(message.savedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <span className="flex items-center gap-1">
                            <MessageSquare className="h-3 w-3" />
                            {message.channelName}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        {selectedMessages.has(message.id) && (
                          <div className="bg-primary text-primary-foreground rounded-full p-1">
                            <div className="w-2 h-2 bg-current rounded-full" />
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}