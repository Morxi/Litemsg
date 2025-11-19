// API client with signature authentication

import { getPrivateKey, getPublicKey, signMessage } from './crypto';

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

export async function createChannel(name: string, description: string, persistMessages: boolean): Promise<any> {
  return apiRequest({
    method: 'POST',
    path: '/channels',
    body: { name, description, persist_messages: persistMessages },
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

