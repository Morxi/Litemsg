// API client with signature authentication

import { getPrivateKey, getPublicKey, signMessage } from './crypto';
import { pb } from './pocketbase';

const API_BASE = '/api';

interface RequestOptions {
  method: string;
  path: string;
  body?: any;
  requiresAuth?: boolean;
}

/**
 * Make an authenticated API request
 */
export async function apiRequest<T = any>(options: RequestOptions): Promise<T> {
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
    body: body ? bodyString : undefined,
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
  public_key: string;
  private_key: string;
  is_admin?: boolean;
}

export async function register(nickname: string): Promise<RegisterResponse> {
  return apiRequest<RegisterResponse>({
    method: 'POST',
    path: '/auth/register',
    body: { nickname },
    requiresAuth: false,
  });
}

export async function getMe(): Promise<any> {
  return apiRequest({
    method: 'GET',
    path: '/auth/me',
  });
}

// Get user info by public key (no auth required)
export async function getUserByPubkey(pubkey: string): Promise<any> {
  return apiRequest({
    method: 'GET',
    path: `/users/${pubkey}`,
    requiresAuth: false,
  });
}

export async function updateNickname(nickname: string): Promise<any> {
  return apiRequest({
    method: 'PATCH',
    path: '/auth/nickname',
    body: { nickname },
  });
}

// Channels API
export async function getChannels(): Promise<any[]> {
  return apiRequest({
    method: 'GET',
    path: '/channels',
    requiresAuth: false,
  });
}

export async function createChannel(
  name: string, 
  description: string, 
  persistMessages: boolean,
  maxAge?: number,
  maxMsgs?: number
): Promise<any> {
  return apiRequest({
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

export async function updateChannel(id: string, data: any): Promise<any> {
  return apiRequest({
    method: 'PATCH',
    path: `/channels/${id}`,
    body: data,
  });
}

export async function deleteChannel(id: string): Promise<any> {
  return apiRequest({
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
): Promise<any> {
  return apiRequest({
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

export async function editMessage(messageId: string, content: string): Promise<any> {
  return apiRequest({
    method: 'PATCH',
    path: `/messages/${messageId}`,
    body: { content },
  });
}

export async function deleteMessage(messageId: string): Promise<any> {
  return apiRequest({
    method: 'DELETE',
    path: `/messages/${messageId}`,
  });
}

// File upload API (requires authentication)
export async function uploadFile(file: File, channelId?: string): Promise<any> {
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
    const record = await pb.collection('chat_attachments').create(formData, {
      headers: Object.keys(headers).length > 0 ? headers : undefined,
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
  } catch (err) {
    console.error("Upload error:", err);
    const message = err instanceof Error ? err.message : 'Unknown error';
    throw new Error(`Upload failed: ${message}`);
  }
}

