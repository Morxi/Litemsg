import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Search, User, Users, X } from 'lucide-react';
import { createDM, searchUsers } from '@/lib/api';
import type { UserInfo, Conversation } from '@/lib/api';
import { getPublicKey } from '@/lib/crypto';

interface CreateDMDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDMCreated?: (dm: Conversation) => void;
  onSavedMessagesSelected?: () => void;
}

interface SearchResult {
  user: UserInfo;
  type: 'user';
}

export default function CreateDMDialog({ open, onOpenChange, onDMCreated, onSavedMessagesSelected }: CreateDMDialogProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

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
  }, [searchTerm]);

  const handleSearch = async (term: string) => {
    try {
      setIsSearching(true);
      setErrorMessage('');

      if (term.trim().length < 2) {
        setSearchResults([]);
        setErrorMessage('Please enter at least 2 characters to search');
        return;
      }

      // Get current user's public key
      const currentUserPubkey = getPublicKey();

      // Search by nickname using the new API
      const searchResponse = await searchUsers(term.trim());

      if (searchResponse.users && searchResponse.users.length > 0) {
        // Filter out current user from search results
        const otherUsers = searchResponse.users.filter(user => user.pubkey !== currentUserPubkey);

        // Check if current user was in the results (user searched for themselves)
        const foundSelf = searchResponse.users.some(user => user.pubkey === currentUserPubkey);

        if (foundSelf) {
          // User searched for themselves, select Saved Messages
          setSearchResults([]);
          setErrorMessage('');
          onSavedMessagesSelected?.();
          onOpenChange(false);
          setSearchTerm('');
        } else if (otherUsers.length > 0) {
          const results: SearchResult[] = otherUsers.map(user => ({
            user,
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
    } catch (err) {
      console.error('Search failed:', err);
      setErrorMessage('Failed to search for users');
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleCreateDM = async (user: UserInfo) => {
    try {
      setIsCreating(true);
      setErrorMessage('');

      const dm = await createDM(user.id);
      onDMCreated?.(dm);
      onOpenChange(false);
      setSearchTerm('');
      setSearchResults([]);
    } catch (err) {
      console.error('Failed to create DM:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create direct message');
    } finally {
      setIsCreating(false);
    }
  };

  const handleClose = () => {
    if (!isCreating) {
      onOpenChange(false);
      setSearchTerm('');
      setSearchResults([]);
      setErrorMessage('');
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Start Direct Message</DialogTitle>
          <DialogDescription>
            Enter a user's nickname to start a direct message conversation
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Search Input */}
          <div className="space-y-2">
            <Label htmlFor="user-search">Search by Nickname</Label>
            <div className="relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                id="user-search"
                placeholder="Enter user's nickname..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
                disabled={isCreating}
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

          {/* Search Results */}
          {(searchResults.length > 0 || isSearching) && (
            <div className="space-y-2">
              <Label>Search Results</Label>
              {isSearching ? (
                <div className="text-sm text-muted-foreground flex items-center gap-2">
                  <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
                  Searching...
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {searchResults.map((result, index) => (
                    <div
                      key={`${result.type}-${index}`}
                      className="flex items-center justify-between p-3 border rounded-lg hover:bg-accent cursor-pointer transition-colors"
                      onClick={() => handleCreateDM(result.user)}
                    >
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center">
                          <User className="h-4 w-4 text-muted-foreground" />
                        </div>
                        <div>
                          <div className="font-medium">{result.user.nickname}</div>
                          <div className="text-sm text-muted-foreground">
                            {result.user.pubkey.slice(0, 8)}...{result.user.pubkey.slice(-8)}
                          </div>
                        </div>
                      </div>
                      <Button size="sm" disabled={isCreating}>
                        {isCreating ? (
                          <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
                        ) : (
                          <Users className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Instructions */}
          {searchResults.length === 0 && !isSearching && !errorMessage && (
            <div className="text-sm text-muted-foreground bg-muted p-3 rounded">
              <p className="mb-2">💡 To start a direct message:</p>
              <ul className="list-disc list-inside space-y-1 text-xs">
                <li>Enter a user's nickname (at least 2 characters)</li>
                <li>Search is case-insensitive and supports partial matches</li>
                <li>Only local users are searchable for now</li>
                <li>You can find your Saved Messages in the sidebar</li>
              </ul>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={handleClose}
            disabled={isCreating}
          >
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

