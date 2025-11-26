import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import type { PublicChannel, Conversation, UserInfo } from '@/lib/api';
import { createDM, getChannelsForUser, searchUsers, joinChannel } from '@/lib/api';
import { getPublicKey } from '@/lib/crypto';
import {
  Search,
  User,
  Users,
  X,
  Hash,
  MessageSquare,
  Crown,
  Lock,
  Globe,
  Shield,
  ShieldOff
} from 'lucide-react';
import { useEffect, useState } from 'react';

interface ChannelExplorerPageProps {
  onChannelSelected?: (channelId: string) => void;
  onChannelJoined?: (channelId: string) => void;
  onDMCreated?: (dm: Conversation) => void;
  onSavedMessagesSelected?: () => void;
  onBack?: () => void;
}

interface SearchResult {
  item: PublicChannel | UserInfo;
  type: 'channel' | 'user';
}

export default function ChannelExplorerPage({
  onChannelSelected,
  onChannelJoined,
  onDMCreated,
  onSavedMessagesSelected,
  onBack
}: ChannelExplorerPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [publicChannels, setPublicChannels] = useState<PublicChannel[]>([]);
  const [isAdminView, setIsAdminView] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingChannels, setIsLoadingChannels] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [activeTab, setActiveTab] = useState<'channels' | 'users'>('channels');

  // Load public channels when component mounts
  useEffect(() => {
    loadPublicChannels();
  }, []);

  // Debounced search effect
  useEffect(() => {
    if (!searchTerm.trim()) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(() => {
      handleSearch(searchTerm.trim());
    }, 300);

    return () => clearTimeout(timer);
  }, [searchTerm, activeTab]);

  const loadPublicChannels = async (forceAdminView?: boolean) => {
    try {
      setIsLoadingChannels(true);
      setErrorMessage('');
      const channels = await getChannelsForUser(forceAdminView);
      setPublicChannels(channels);
      // Only auto-detect admin view if not manually forced
      if (forceAdminView === undefined) {
        const hasPrivateChannels = channels.some(ch => ch.is_private);
        setIsAdminView(hasPrivateChannels);
      }
    } catch (err) {
      console.error('Failed to load channels:', err);
      setErrorMessage('Failed to load channels');
    } finally {
      setIsLoadingChannels(false);
    }
  };

  const toggleAdminView = async () => {
    const newAdminView = !isAdminView;
    setIsAdminView(newAdminView);
    await loadPublicChannels(newAdminView);
  };

  const handleSearch = async (term: string) => {
    try {
      setIsSearching(true);
      setErrorMessage('');

      if (activeTab === 'channels') {
        // Search public channels
        const filteredChannels = publicChannels.filter(channel =>
          channel.name.toLowerCase().includes(term.toLowerCase()) ||
          channel.description.toLowerCase().includes(term.toLowerCase())
        );

        const results: SearchResult[] = filteredChannels.map(channel => ({
          item: channel,
          type: 'channel' as const
        }));
        setSearchResults(results);
      } else {
        // Search users
        const currentUserPubkey = getPublicKey();
        const searchResponse = await searchUsers(term.trim());

        if (searchResponse.users && searchResponse.users.length > 0) {
          const otherUsers = searchResponse.users.filter(user => user.pubkey !== currentUserPubkey);

          const foundSelf = searchResponse.users.some(user => user.pubkey === currentUserPubkey);

          if (foundSelf) {
            setSearchResults([]);
            setErrorMessage('');
            onSavedMessagesSelected?.();
            setSearchTerm('');
          } else if (otherUsers.length > 0) {
            const results: SearchResult[] = otherUsers.map(user => ({
              item: user,
              type: 'user' as const
            }));
            setSearchResults(results);
          } else {
            setSearchResults([]);
            setErrorMessage('No other users found with this nickname');
          }
        } else {
          setSearchResults([]);
          setErrorMessage('No users found with this nickname');
        }
      }
    } catch (err) {
      console.error('Search failed:', err);
      setErrorMessage('Failed to search');
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectChannel = async (channelId: string) => {
    try {
      setIsCreating(true);
      setErrorMessage('');

      // Join the channel first
      const currentUserPubkey = getPublicKey();
      if (!currentUserPubkey) {
        throw new Error('User not authenticated');
      }
      await joinChannel(currentUserPubkey, channelId);

      // Notify that channel was joined (to refresh channel list)
      onChannelJoined?.(channelId);

      // Then notify parent component to switch to the channel
      onChannelSelected?.(channelId);
      setSearchTerm('');
      setSearchResults([]);
    } catch (err) {
      console.error('Failed to join channel:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Failed to join channel');
    } finally {
      setIsCreating(false);
    }
  };

  const handleCreateDM = async (user: UserInfo) => {
    try {
      setIsCreating(true);
      setErrorMessage('');
      const dm = await createDM(user.id);
      // Notify creation for any external handlers
      onDMCreated?.(dm);
      // Refresh channel lists so the DM appears in the sidebar
      onChannelJoined?.(dm.id);
      // Switch to the newly created DM immediately
      onChannelSelected?.(dm.id);
      setSearchTerm('');
      setSearchResults([]);
    } catch (err) {
      console.error('Failed to create DM:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create direct message');
    } finally {
      setIsCreating(false);
    }
  };

  const handleBack = () => {
    if (!isCreating) {
      onBack?.();
    }
  };

  const getChannelIcon = (channel: PublicChannel) => {
    if (channel.is_private) {
      return <Lock className="h-4 w-4" />;
    }
    if (channel.allow_guest_messages) {
      return <Globe className="h-4 w-4" />;
    }
    return <Hash className="h-4 w-4" />;
  };

  return (
    <div className="flex flex-col h-full max-w-6xl mx-auto p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-2">
            <h1 className="text-3xl font-bold">
              {isAdminView ? 'All Channels' : 'Discover Channels'}
            </h1>
            {/* Admin View Toggle Button - Only show if user has admin access */}
            {publicChannels.some(ch => ch.is_private) && (
              <Button
                variant={isAdminView ? "default" : "outline"}
                size="sm"
                onClick={toggleAdminView}
                disabled={isLoadingChannels || isCreating}
                className="flex items-center gap-2"
              >
                {isAdminView ? (
                  <>
                    <Shield className="h-4 w-4" />
                    Admin View
                  </>
                ) : (
                  <>
                    <ShieldOff className="h-4 w-4" />
                    User View
                  </>
                )}
              </Button>
            )}
          </div>
          <p className="text-muted-foreground">
            {isAdminView
              ? 'Browse all channels on the server (admin access)'
              : 'Browse public channels or find users to start direct messages'
            }
          </p>
        </div>
        {onBack && (
          <Button
            variant="outline"
            onClick={handleBack}
            disabled={isCreating}
          >
            ← Back
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-hidden flex flex-col space-y-4 py-4">
        {/* Tab Navigation */}
        <div className="flex space-x-1 p-1 bg-muted rounded-lg">
          <Button
            variant={activeTab === 'channels' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('channels')}
            className="flex-1"
          >
            <Hash className="h-4 w-4 mr-2" />
            {isAdminView ? 'All Channels' : 'Public Channels'}
          </Button>
          <Button
            variant={activeTab === 'users' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('users')}
            className="flex-1"
          >
            <Users className="h-4 w-4 mr-2" />
            Direct Messages
          </Button>
        </div>

        {/* Search Input */}
        <div className="space-y-2">
          <Label htmlFor="search">
            {activeTab === 'channels' ? 'Search Channels' : 'Search Users'}
          </Label>
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              id="search"
              placeholder={activeTab === 'channels'
                ? "Search channel names or descriptions..."
                : "Enter user's nickname..."
              }
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
              disabled={isCreating || (activeTab === 'channels' && isLoadingChannels)}
            />
            {searchTerm && (
              <Button
                variant="ghost"
                size="sm"
                className="absolute right-1 top-1 h-6 w-6 p-0"
                onClick={() => setSearchTerm('')}
              >
                <X className="h-3 w-3" />
              </Button>
            )}
          </div>
        </div>

        {/* Error Message */}
        {errorMessage && (
          <div className="text-sm text-destructive bg-destructive/10 p-2 rounded">
            {errorMessage}
          </div>
        )}

        {/* Content Area */}
        <div className="flex-1 overflow-hidden">
          <div className="space-y-2 h-full overflow-y-auto">
            <Label>
              {activeTab === 'channels'
                ? (searchTerm ? 'Search Results' : (isAdminView ? 'All Channels' : 'Available Public Channels'))
                : 'Search Results'
              }
            </Label>

            {(activeTab === 'channels' && isLoadingChannels) ? (
              <div className="text-sm text-muted-foreground flex items-center gap-2">
                <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
                {isAdminView ? 'Loading all channels...' : 'Loading public channels...'}
              </div>
            ) : activeTab === 'channels' && !searchTerm ? (
              // Show all channels by default
              <div className="space-y-2">
                {publicChannels.map((channel) => {
                  // Add safety checks for channel
                  if (!channel || !channel.id || !channel.name) {
                    console.warn('Invalid channel data:', channel);
                    return null;
                  }
                  return (
                    <div
                      key={`channel-${channel.id}`}
                      className="flex items-center justify-between p-4 border rounded-lg hover:bg-accent cursor-pointer transition-colors"
                      onClick={() => handleSelectChannel(channel.id)}
                    >
                      <div className="flex items-center gap-3 flex-1">
                        <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center">
                          {getChannelIcon(channel)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium truncate">{channel.name}</span>
                            {channel.is_private && (
                              <Badge variant="destructive" className="text-xs">
                                <Lock className="h-3 w-3 mr-1" />
                                Private
                              </Badge>
                            )}
                            {channel.allow_guest_messages && !channel.is_private && (
                              <Badge variant="secondary" className="text-xs">
                                <Globe className="h-3 w-3 mr-1" />
                                Public
                              </Badge>
                            )}
                            {channel.type === 'group' && (
                              <Badge variant="outline" className="text-xs">
                                <Users className="h-3 w-3 mr-1" />
                                Group
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground truncate">
                            {channel.description || 'No description'}
                          </p>
                          <div className="flex items-center gap-4 text-xs text-muted-foreground mt-1">
                            <span>{channel.message_count || 0} messages</span>
                            {(channel.member_count !== undefined) && (
                              <span>{channel.member_count} members</span>
                            )}
                            {channel.persist_messages && (
                              <span className="flex items-center gap-1">
                                <Lock className="h-3 w-3" />
                                Persistent
                              </span>
                            )}
                            {channel.max_members && (
                              <span>Max: {channel.max_members}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <Button size="sm" variant="outline" disabled={isCreating}>
                        {isCreating ? (
                          <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
                        ) : (
                          <Hash className="h-4 w-4 mr-2" />
                        )}
                        {isCreating ? 'Joining...' : 'Join'}
                      </Button>
                    </div>
                  );
                })}
              </div>
            ) : (isSearching || searchResults.length > 0) ? (
              // Show search results
              <div className="space-y-2">
                {isSearching ? (
                  <div className="text-sm text-muted-foreground flex items-center gap-2">
                    <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
                    Searching...
                  </div>
                ) : (
                  searchResults.map((result) => {
                    if (result.type === 'channel') {
                      const channel = result.item as PublicChannel;
                      // Add safety checks for channel
                      if (!channel || !channel.id || !channel.name) {
                        console.warn('Invalid channel data:', channel);
                        return null;
                      }
                      return (
                        <div
                          key={`channel-${channel.id}`}
                          className="flex items-center justify-between p-4 border rounded-lg hover:bg-accent cursor-pointer transition-colors"
                          onClick={() => handleSelectChannel(channel.id)}
                        >
                          <div className="flex items-center gap-3 flex-1">
                            <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center">
                              {getChannelIcon(channel)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-medium truncate">{channel.name}</span>
                                {channel.is_private && (
                                  <Badge variant="destructive" className="text-xs">
                                    <Lock className="h-3 w-3 mr-1" />
                                    Private
                                  </Badge>
                                )}
                                {channel.allow_guest_messages && !channel.is_private && (
                                  <Badge variant="secondary" className="text-xs">
                                    <Globe className="h-3 w-3 mr-1" />
                                    Public
                                  </Badge>
                                )}
                                {channel.type === 'group' && (
                                  <Badge variant="outline" className="text-xs">
                                    <Users className="h-3 w-3 mr-1" />
                                    Group
                                  </Badge>
                                )}
                              </div>
                              <p className="text-sm text-muted-foreground truncate">
                                {channel.description || 'No description'}
                              </p>
                              <div className="flex items-center gap-4 text-xs text-muted-foreground mt-1">
                                <span>{channel.message_count || 0} messages</span>
                                {(channel.member_count !== undefined) && (
                                  <span>{channel.member_count} members</span>
                                )}
                                {channel.persist_messages && (
                                  <span className="flex items-center gap-1">
                                    <Lock className="h-3 w-3" />
                                    Persistent
                                  </span>
                                )}
                                {channel.max_members && (
                                  <span>Max: {channel.max_members}</span>
                                )}
                              </div>
                            </div>
                          </div>
                          <Button size="sm" variant="outline" disabled={isCreating}>
                            {isCreating ? (
                              <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
                            ) : (
                              <Hash className="h-4 w-4 mr-2" />
                            )}
                            {isCreating ? 'Joining...' : 'Join'}
                          </Button>
                        </div>
                      );
                    } else {
                      const user = result.item as UserInfo;
                      // Add safety checks
                      if (!user || !user.id || !user.nickname) {
                        console.warn('Invalid user data:', user);
                        return null;
                      }
                      return (
                        <div
                          key={`user-${user.id}`}
                          className="flex items-center justify-between p-3 border rounded-lg hover:bg-accent cursor-pointer transition-colors"
                          onClick={() => handleCreateDM(user)}
                        >
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center">
                              {user.is_admin ? (
                                <Crown className="h-4 w-4 text-yellow-500" />
                              ) : (
                                <User className="h-4 w-4 text-muted-foreground" />
                              )}
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-medium">{user.nickname}</span>
                                {user.is_admin && (
                                  <Badge variant="secondary" className="text-xs">
                                    <Crown className="h-3 w-3 mr-1" />
                                    Admin
                                  </Badge>
                                )}
                              </div>
                              <div className="text-sm text-muted-foreground">
                                {user.pubkey ? `${user.pubkey.slice(0, 8)}...${user.pubkey.slice(-8)}` : 'No pubkey available'}
                              </div>
                            </div>
                          </div>
                          <Button size="sm" disabled={isCreating}>
                            {isCreating ? (
                              <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
                            ) : (
                              <MessageSquare className="h-4 w-4 mr-2" />
                            )}
                            Message
                          </Button>
                        </div>
                      );
                    }
                  })
                )}
              </div>
            ) : (
              <div className="text-sm text-muted-foreground bg-muted p-4 rounded flex-1 flex items-center justify-center">
                <div className="text-center">
                  {activeTab === 'users' ? (
                    <>
                      <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
                      <p className="mb-2">💡 To start a direct message:</p>
                      <ul className="list-disc list-inside space-y-1 text-xs text-left">
                        <li>Enter a user's nickname (at least 2 characters)</li>
                        <li>Search is case-insensitive and supports partial matches</li>
                        <li>Only local users are searchable for now</li>
                      </ul>
                    </>
                  ) : searchTerm ? (
                    <>
                      <Hash className="h-8 w-8 mx-auto mb-2 opacity-50" />
                      <p className="mb-2">No channels found matching your search</p>
                      <p className="text-xs">Try adjusting your search terms</p>
                    </>
                  ) : (
                    <>
                      <Hash className="h-8 w-8 mx-auto mb-2 opacity-50" />
                      <p className="mb-2">{isAdminView ? 'No channels configured' : 'No channels available'}</p>
                      <p className="text-xs">{isAdminView ? 'Create channels in the admin panel' : 'Please check back later for available channels'}</p>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
