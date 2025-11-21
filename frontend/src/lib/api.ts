// API client with signature authentication

import { getPrivateKey, getPublicKey, signMessage } from './crypto';
import { pb } from './pocketbase';
import type { Channel } from '@/hooks/useNatsClient';

const API_BASE = '/api';

interface RequestOptions {
  method: string;
  path: string;
  body?: unknown;
  requiresAuth?: boolean;
}

export interface AuthUser {
  id: string;
  nickname: string;
  federated_nickname: string;
  site_host: string;
  is_admin: boolean;
  avatar?: string | null;
  public_key?: string;
}

export interface UserProfile {
  id: string;
  nickname: string;
  site_host: string;
  pubkey: string;
  is_admin: boolean;
  avatar?: string;
  created: string;
}

export interface UpdateChannelPayload {
  description?: string;
  persist_messages?: boolean;
  allow_guest_messages?: boolean;
  allow_guest_uploads?: boolean;
  is_private?: boolean;
  max_age_days?: number;
  max_msgs?: number;
}

export interface ApiSuccessResponse {
  success: boolean;
  message?: string;
  [key: string]: unknown;
}

interface PocketBaseAttachmentRecord {
  id: string;
  collectionId?: string;
  collectionName?: string;
  created?: string;
  updated?: string;
  file: string;
  original_filename?: string;
  mime_type?: string;
  size?: number;
  [key: string]: unknown;
}

export interface UploadFileResponse extends PocketBaseAttachmentRecord {
  filename: string;
  url: string;
}

export interface UpdateAvatarResponse {
  avatar: string | null;
}

export interface SiteConfig {
  site_name: string; // Keep as site_name for config consistency
}

/**
 * Make an authenticated API request
 */
export async function apiRequest<T = unknown>(options: RequestOptions): Promise<T> {
  const { method, path, body, requiresAuth = true } = options;
  
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  
  let bodyString = '';
  if (body) {
    bodyString = JSON.stringify(body);
  }
  
  // Full path for signing (includes API_BASE)
  const fullPath = `${API_BASE}${path}`;
  
  // Add authentication headers if required
  if (requiresAuth) {
    const privateKey = getPrivateKey();
    const publicKey = getPublicKey();
    
    if (!privateKey || !publicKey) {
      throw new Error('Not authenticated. Please register or login.');
    }
    
    const timestamp = Math.floor(Date.now() / 1000).toString();
    
    // Construct message to sign: METHOD|FULL_PATH|BODY|TIMESTAMP
    // Use fullPath (with /api prefix) to match backend verification
    const message = `${method}|${fullPath}|${bodyString}|${timestamp}`;
    
    // Debug logging
    console.log('[API] Signing request:', {
      method,
      fullPath,
      bodyLength: bodyString.length,
      timestamp,
      message,
      pubkey: publicKey.substring(0, 16) + '...',
    });
    
    // Sign the message
    const signature = await signMessage(message, privateKey);
    
    console.log('[API] Signature created:', signature.substring(0, 32) + '...');
    
    headers['X-Pubkey'] = publicKey;
    headers['X-Signature'] = signature;
    headers['X-Timestamp'] = timestamp;
  }
  
  const response = await fetch(fullPath, {
    method,
    headers,
    body: body ? bodyString : null,
  });
  
  if (!response.ok) {
    const errorText = await response.text();
    let errorMessage = `Request failed: ${response.statusText}`;
    try {
      const errorJson = JSON.parse(errorText);
      errorMessage = errorJson.message || errorMessage;
    } catch {
      errorMessage = errorText || errorMessage;
    }
    throw new Error(errorMessage);
  }
  
  const data = await response.json();
  return data as T;
}

// Auth API
export interface RegisterResponse {
  user_id: string;
  nickname: string;
  federated_nickname: string;
  site_host: string;
  public_key: string;
  private_key: string;
  is_admin?: boolean;
}

export interface HomelandRegisterResponse {
  user_id: string;
  nickname: string;
  federated_nickname: string;
  site_host: string;
  public_key: string;
  is_admin?: boolean;
  was_created: boolean;
}

export async function register(nickname: string): Promise<RegisterResponse> {
  return apiRequest<RegisterResponse>({
    method: 'POST',
    path: '/auth/register',
    body: { nickname },
    requiresAuth: false,
  });
}

export async function registerHomeland(nickname: string): Promise<HomelandRegisterResponse> {
  return apiRequest<HomelandRegisterResponse>({
    method: 'POST',
    path: '/auth/register/homeland',
    body: { nickname },
  });
}

export async function getMe(): Promise<AuthUser> {
  return apiRequest<AuthUser>({
    method: 'GET',
    path: '/auth/me',
  });
}

export async function getSiteConfig(): Promise<SiteConfig> {
  // Make a public request (no auth required) for site config
  const response = await fetch(`${API_BASE}/config/site`);
  if (!response.ok) {
    throw new Error(`Failed to fetch site config: ${response.status}`);
  }
  return response.json();
}

// Get user info by public key (no auth required)
export async function getUserByPubkey(pubkey: string): Promise<UserProfile> {
  return apiRequest<UserProfile>({
    method: 'GET',
    path: `/users/${pubkey}`,
    requiresAuth: false,
  });
}

// Discover user info by public key with automatic import/registration
export async function discoverUser(pubkey: string, options?: {
  nickname?: string;
  siteHost?: string;
  avatar?: string;
}): Promise<UserProfile & { status: string }> {
  return apiRequest<UserProfile & { status: string }>({
    method: 'POST',
    path: `/users/${pubkey}/discover`,
    body: options || {},
    requiresAuth: false,
  });
}

export async function updateNickname(nickname: string): Promise<AuthUser> {
  return apiRequest<AuthUser>({
    method: 'PATCH',
    path: '/auth/nickname',
    body: { nickname },
  });
}

export async function updateAvatar(avatarUrl: string | null): Promise<UpdateAvatarResponse> {
  return apiRequest<UpdateAvatarResponse>({
    method: 'PATCH',
    path: '/auth/avatar',
    body: { avatar: avatarUrl },
  });
}

// Channels API Types
export interface CreateDMPayload {
  user_id: string;
}


// User Search API Types
export interface SearchUsersResponse {
  users: UserInfo[];
  total: number;
  pagination?: {
    page: number;
    per_page: number;
    total_pages: number;
  };
}

export interface UserInfo {
  id: string;
  nickname: string;
  pubkey: string;
  avatar?: string;
  is_admin: boolean;
}

// Public Channels API for NATS connections and guest browsing
export interface PublicChannel {
  id: string;
  name: string;
  description: string;
  persist_messages: boolean;
  allow_guest_messages: boolean;
  allow_guest_uploads: boolean;
  message_count: number;
  created: string;
  updated: string;
}

export interface PublicChannelsResponse {
  channels: PublicChannel[];
}

export async function getPublicChannels(): Promise<PublicChannel[]> {
  // No authentication required
  const response = await fetch(`${API_BASE}/channels`);
  if (!response.ok) {
    throw new Error(`Failed to fetch public channels: ${response.statusText}`);
  }
  return response.json();
}

export async function createDM(userId: string): Promise<Channel> {
  return apiRequest<Channel>({
    method: 'POST',
    path: '/channels/dm',
    body: { user_id: userId },
  });
}

export async function createChannel(
  name: string, 
  description: string, 
  persistMessages: boolean,
  maxAge?: number,
  maxMsgs?: number
): Promise<Channel> {
  return apiRequest<Channel>({
    method: 'POST',
    path: '/channels',
    body: { 
      name, 
      description, 
      persist_messages: persistMessages,
      max_age_days: maxAge,
      max_msgs: maxMsgs
    },
  });
}

export async function updateChannel(id: string, data: UpdateChannelPayload): Promise<Channel> {
  return apiRequest<Channel>({
    method: 'PATCH',
    path: `/channels/${id}`,
    body: data,
  });
}

export async function deleteChannel(id: string): Promise<ApiSuccessResponse> {
  return apiRequest<ApiSuccessResponse>({
    method: 'DELETE',
    path: `/channels/${id}`,
  });
}

// Messages API
export async function sendMessage(
  channel: string,
  content: string,
  messageId: string,
  timestamp: number,
  messagePubkey: string,
  messageSignature: string
): Promise<ApiSuccessResponse> {
  return apiRequest<ApiSuccessResponse>({
    method: 'POST',
    path: '/messages',
    body: {
      channel,
      content,
      message_id: messageId,
      timestamp,
      message_pubkey: messagePubkey,
      message_signature: messageSignature,
    },
  });
}

export async function editMessage(messageId: string, content: string): Promise<ApiSuccessResponse> {
  return apiRequest<ApiSuccessResponse>({
    method: 'PATCH',
    path: `/messages/${messageId}`,
    body: { content },
  });
}

export async function deleteMessage(messageId: string): Promise<ApiSuccessResponse> {
  return apiRequest<ApiSuccessResponse>({
    method: 'DELETE',
    path: `/messages/${messageId}`,
  });
}

// File upload API (requires authentication)
// User Channels API - Complete channel information for authenticated users
export interface UserChannel {
  id: string;
  name: string;
  description: string;
  type: string;
  is_private: boolean;
  persist_messages: boolean;
  message_count: number;
  allow_guest_messages: boolean;
  allow_guest_uploads: boolean;
  max_members: number;
  sort_order: number;
  role: string;
  member_id: string;
  created: string;
  updated: string;
  target_user?: {
    id: string;
    nickname: string;
    avatar: string;
  };
}

export interface UserChannelsResponse {
  channels: UserChannel[];
  total: number;
  user_id?: string;
  user_pubkey?: string;
  user_nickname?: string;
}

export interface UpdateChannelSortRequest {
  channels: Array<{
    id: string;
    sort_order: number;
  }>;
}

export async function getUserChannels(pubkey: string): Promise<UserChannelsResponse> {
  return apiRequest<UserChannelsResponse>({
    method: 'GET',
    path: `/users/${pubkey}/channels`,
  });
}


// User Search API
export async function searchUsers(query: string, page = 1, perPage = 10): Promise<SearchUsersResponse> {
  const params = new URLSearchParams({
    q: query,
    page: page.toString(),
    per_page: perPage.toString(),
  });

  // This is a public endpoint, no auth required
  const response = await fetch(`${API_BASE}/users/search?${params}`);
  if (!response.ok) {
    throw new Error(`Search failed: ${response.statusText}`);
  }
  return response.json();
}

export async function updateChannelSortOrder(pubkey: string, channels: UpdateChannelSortRequest['channels']): Promise<ApiSuccessResponse> {
  return apiRequest<ApiSuccessResponse>({
    method: 'PUT',
    path: `/users/${pubkey}/channels/sort`,
    body: { channels },
  });
}

export async function leaveChannel(pubkey: string, channelId: string): Promise<ApiSuccessResponse> {
  return apiRequest<ApiSuccessResponse>({
    method: 'DELETE',
    path: `/users/${pubkey}/channels/${channelId}`,
  });
}

// File upload API (requires authentication)
export async function uploadFile(file: File, channelId?: string): Promise<UploadFileResponse> {
  const formData = new FormData();
  formData.append('file', file);

  // Include channel ID if provided (for permission checks)
  if (channelId) {
    formData.append('channel_id', channelId);
  }

  // Get authentication credentials (optional for guest users)
  const timestamp = Math.floor(Date.now() / 1000).toString(); // Unix timestamp in seconds
  const publicKey = getPublicKey();
  const privateKey = getPrivateKey();

  // Prepare headers object
  const headers: Record<string, string> = {};

  // If authenticated, add signature headers
  if (publicKey && privateKey) {
    // Sign the request
    // For standard create, the path is /api/collections/chat_attachments/records
    // Method is POST.
    // Body is treated as empty string for multipart signature verification (as agreed in backend).

    const method = 'POST';
    const path = '/api/collections/chat_attachments/records';
    const body = ''; // Empty body for multipart/form-data signature
    const message = `${method}|${path}|${body}|${timestamp}`;

    // Sign the message
    const signature = await signMessage(message, privateKey);

    headers['X-Pubkey'] = publicKey;
    headers['X-Timestamp'] = timestamp;
    headers['X-Signature'] = signature;
  }
  // If not authenticated (guest user), headers remain empty and backend will handle accordingly

  try {
    // Use PocketBase SDK to upload
    const record = await pb.collection<PocketBaseAttachmentRecord>('chat_attachments').create(formData, {
      headers: Object.keys(headers).length > 0 ? headers : {},
    });

    // Construct the download URL
    // Format: /api/files/{collectionId}/{recordId}/{filename}
    const filename = record.file;
    const url = pb.files.getUrl(record, filename);

    return {
      ...record,
      url: url,
      filename: filename, // Ensure filename is available at top level if needed
    };
  } catch (err: unknown) {
    console.error("Upload error:", err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    throw new Error(`Upload failed: ${message}`);
  }
}
