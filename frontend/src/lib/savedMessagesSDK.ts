// PocketBase SDK direct query functions for saved messages
import { toast } from 'sonner';
import { getPublicKey } from './crypto';
import { logger } from './logger';
import { pb } from './pocketbase';

// Types matching the backend schema
export interface SavedMessageRecord {
  id: string;
  user_id: string;
  title: string;
  content: string;
  content_type: 'text' | 'markdown' | 'html';
  category?: string;
  tags?: string;
  folder?: string;
  source_info?: Record<string, any>;
  created: string;
  updated: string;
}

export interface SaveMessageRequest {
  title?: string;
  content: string;
  contentType: 'text' | 'markdown' | 'html';
  category?: string;
  tags?: string;
  folder?: string;
  sourceInfo?: Record<string, any>;
}

export interface SavedMessageListResponse {
  items: SavedMessageRecord[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}

export interface SavedMessageFilter {
  category?: string;
  folder?: string;
  tags?: string;
  search?: string;
  sortBy?: 'created' | 'updated' | 'title' | 'category' | 'folder';
  limit?: number;
  page?: number;
}

/**
 * Save a new message using PocketBase SDK
 */
export async function saveMessageWithSDK(request: SaveMessageRequest): Promise<SavedMessageRecord> {
  try {
    logger.log('[PocketBase SDK] Saving message with SDK:', {
      title: request.title,
      contentType: request.contentType,
      category: request.category
    });

    // Get user ID from crypto keys (our custom auth system)
    const userId = getPublicKey();
    if (!userId) {
      throw new Error('User not authenticated - no public key available');
    }

    logger.log('[PocketBase SDK] Using user ID for save:', userId.substring(0, 8) + '...');

    const data = {
      user_id: userId,
      title: request.title,
      content: request.content,
      content_type: request.contentType,
      category: request.category || null,
      tags: request.tags || null,
      folder: request.folder || null,
      source_info: request.sourceInfo || null,
    };

    const record = await pb.collection('saved_messages').create<SavedMessageRecord>(data);

    logger.log('[PocketBase SDK] Message saved successfully:', record.id);
    toast.success('Message saved successfully!');
    return record;
  } catch (error) {
    logger.error('[PocketBase SDK] Failed to save message:', error);

    // Show user-friendly error message
    if (error instanceof Error) {
      toast.error('Failed to save message, Maybe Network or Permission Error');
    }

    throw error;
  }
}

/**
 * Get saved messages using PocketBase SDK with filtering
 */
export async function getSavedMessagesWithSDK(filter: SavedMessageFilter = {}, abortSignal?: AbortSignal): Promise<SavedMessageListResponse> {
  try {
    logger.log('[PocketBase SDK] Fetching saved messages with filter:', filter);

    // Check authentication state first
    if (!pb.authStore.isValid) {
      throw new Error('PocketBase authentication invalid - user not properly authenticated');
    }

    // Get user ID from crypto keys (our custom auth system)
    const userId = getPublicKey();
    if (!userId) {
      throw new Error('User not authenticated - no public key available');
    }

    logger.log('[PocketBase SDK] Using user ID for query:', userId.substring(0, 8) + '...');

    // Build filter expression
    let filterExpr = `user_id = "${userId}"`;

    if (filter.category && filter.category !== 'all') {
      filterExpr += ` && category = "${filter.category}"`;
    }

    if (filter.folder && filter.folder !== 'all') {
      filterExpr += ` && folder = "${filter.folder}"`;
    }

    if (filter.tags) {
      filterExpr += ` && tags ~ "${filter.tags}"`;
    }

    if (filter.search) {
      filterExpr += ` && (title ~ "${filter.search}" || content ~ "${filter.search}")`;
    }

    // Set sort order
    let sort = '-updated'; // Default: recently updated first
    switch (filter.sortBy) {
      case 'created':
        sort = '-created';
        break;
      case 'title':
        sort = 'title';
        break;
      case 'category':
        sort = 'category';
        break;
      case 'folder':
        sort = 'folder';
        break;
    }

    // Set pagination
    const page = filter.page || 1;
    const perPage = filter.limit || 50;

    // Execute query with options
    const options: any = {
      filter: filterExpr,
      sort: sort,
      $autoCancel: false,
    };

    // Only add cancel key if we have an abort signal
    if (abortSignal) {
      options.$cancelKey = 'saved-messages-request';
    }

    const result = await pb.collection('saved_messages').getList<SavedMessageRecord>(page, perPage, options);

    logger.log('[PocketBase SDK] Fetched saved messages:', result.items.length);

    return {
      items: result.items,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
      page: result.page,
      perPage: result.perPage,
    };
  } catch (error) {
    logger.error('[PocketBase SDK] Failed to fetch saved messages:', error);

    // Re-throw with more context if it's an abort error
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Request was cancelled due to component unmounting or page navigation');
    }

    // Show user-friendly error message
    if (error instanceof Error && !error.message.includes('Request was cancelled')) {
      if (error instanceof Error) {
        if (error.message.includes('40')) {
          toast.error('No permission to view saved messages');
        } else if (error.message.includes('network') || error.message.includes('fetch') || error.message.includes('ECONNREFUSED')) {
          toast.error('Network error - please check your connection');
        } else {
          toast.error('Failed to load saved messages');
        }
      } else {
        toast.error('Failed to load saved messages');
      }
    }

    throw error;
  }
}

/**
 * Get a single saved message by ID
 */
export async function getSavedMessageById(messageId: string): Promise<SavedMessageRecord> {
  try {
    logger.log('[PocketBase SDK] Fetching saved message:', messageId);

    // Get user ID from crypto keys (our custom auth system)
    const userId = getPublicKey();
    if (!userId) {
      throw new Error('User not authenticated - no public key available');
    }

    const record = await pb.collection('saved_messages').getOne<SavedMessageRecord>(messageId);

    // Verify ownership
    if (record.user_id !== userId) {
      throw new Error('Access denied: You can only view your own saved messages');
    }

    logger.log('[PocketBase SDK] Fetched saved message successfully:', record.id);
    return record;
  } catch (error) {
    logger.error('[PocketBase SDK] Failed to fetch saved message:', error);
    throw error;
  }
}

/**
 * Update a saved message
 */
export async function updateSavedMessageWithSDK(
  messageId: string,
  updates: Partial<Omit<SavedMessageRecord, 'id' | 'user_id' | 'created' | 'updated'>>
): Promise<SavedMessageRecord> {
  try {
    logger.log('[PocketBase SDK] Updating saved message:', messageId);

    // First verify ownership by fetching the record
    const existing = await getSavedMessageById(messageId);

    const data = {
      title: updates.title !== undefined ? updates.title : existing.title,
      content: updates.content !== undefined ? updates.content : existing.content,
      content_type: updates.content_type !== undefined ? updates.content_type : existing.content_type,
      category: updates.category !== undefined ? updates.category : existing.category,
      tags: updates.tags !== undefined ? updates.tags : existing.tags,
      folder: updates.folder !== undefined ? updates.folder : existing.folder,
      source_info: updates.source_info !== undefined ? updates.source_info : existing.source_info,
    };

    const record = await pb.collection('saved_messages').update<SavedMessageRecord>(messageId, data);

    logger.log('[PocketBase SDK] Message updated successfully:', record.id);
    return record;
  } catch (error) {
    logger.error('[PocketBase SDK] Failed to update saved message:', error);
    throw error;
  }
}

/**
 * Delete a saved message
 */
export async function deleteSavedMessageWithSDK(messageId: string): Promise<void> {
  try {
    logger.log('[PocketBase SDK] Deleting saved message:', messageId);

    // Get user ID from crypto keys (our custom auth system)
    const userId = getPublicKey();
    if (!userId) {
      throw new Error('User not authenticated - no public key available');
    }

    // First verify ownership by fetching the record
    const record = await pb.collection('saved_messages').getOne<SavedMessageRecord>(messageId);
    if (record.user_id !== userId) {
      throw new Error('Access denied: You can only delete your own saved messages');
    }

    await pb.collection('saved_messages').delete(messageId);

    logger.log('[PocketBase SDK] Message deleted successfully:', messageId);
  } catch (error) {
    logger.error('[PocketBase SDK] Failed to delete saved message:', error);

    // Show user-friendly error message
    if (error instanceof Error) {
      if (error.message.includes('40')) {
        toast.error('No permission to delete saved message');
      } else if (error.message.includes('network') || error.message.includes('fetch') || error.message.includes('ECONNREFUSED')) {
        toast.error('Network error - please check your connection');
      } else {
        toast.error('Failed to delete saved message');
      }
    } else {
      toast.error('Failed to delete saved message');
    }

    throw error;
  }
}

/**
 * Get unique categories for the current user
 */
export async function getSavedMessageCategories(): Promise<string[]> {
  try {
    logger.log('[PocketBase SDK] Fetching saved message categories');

    // Get user ID from crypto keys (our custom auth system)
    const userId = getPublicKey();
    if (!userId) {
      throw new Error('User not authenticated - no public key available');
    }

    // Get records with non-null categories
    const result = await pb.collection('saved_messages').getFullList<SavedMessageRecord>(200, {
      filter: `user_id = "${userId}" && category != null && category != ""`,
      fields: 'category',
    });

    // Extract unique categories
    const categories = Array.from(
      new Set(result.map(record => record.category).filter(Boolean))
    ) as string[];

    logger.log('[PocketBase SDK] Fetched categories:', categories.length);
    return categories;
  } catch (error) {
    logger.error('[PocketBase SDK] Failed to fetch saved message categories:', error);
    return [];
  }
}

/**
 * Search saved messages with advanced filters
 */
export async function searchSavedMessages(query: string, options: SavedMessageFilter = {}): Promise<SavedMessageRecord[]> {
  try {
    logger.log('[PocketBase SDK] Searching saved messages:', { query, options });

    // Get user ID from crypto keys (our custom auth system)
    const userId = getPublicKey();
    if (!userId) {
      throw new Error('User not authenticated - no public key available');
    }

    // Build search filter
    let filterExpr = `user_id = "${userId}"`;
    filterExpr += ` && (title ~ "${query}" || content ~ "${query}")`;

    if (options.category && options.category !== 'all') {
      filterExpr += ` && category = "${options.category}"`;
    }

    if (options.folder && options.folder !== 'all') {
      filterExpr += ` && folder = "${options.folder}"`;
    }

    // Execute search with higher limit
    const result = await pb.collection('saved_messages').getFullList<SavedMessageRecord>(100, {
      filter: filterExpr,
      sort: '-updated',
    });

    logger.log('[PocketBase SDK] Search results:', result.length);
    return result;
  } catch (error) {
    logger.error('[PocketBase SDK] Failed to search saved messages:', error);
    throw error;
  }
}

// Convert between different message formats for compatibility
export function convertToLegacyFormat(savedMessage: SavedMessageRecord): any {
  return {
    id: savedMessage.id,
    messageId: savedMessage.id, // For compatibility with existing SavedMessage type
    channelId: 'saved-messages',
    channelName: 'Saved Messages',
    senderNickname: 'You',
    senderPubkey: savedMessage.user_id,
    content: savedMessage.content,
    messageType: savedMessage.content_type,
    originalTimestamp: savedMessage.created,
    attachments: [],
    category: savedMessage.category,
    notes: '', // Not in the new schema
    starred: false, // Not in the new schema
    savedAt: savedMessage.created,
    created: savedMessage.created,
    updated: savedMessage.updated,
  };
}