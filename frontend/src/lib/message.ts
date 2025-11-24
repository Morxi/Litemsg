// Message signing utilities

import { getPrivateKey, getPublicKey, signMessage } from './crypto';

export interface SignedMessage {
  message_id: string;
  channel: string;
  content: string;
  timestamp: number;
  message_pubkey: string;
  message_signature: string;
}

// Channel message with enhanced permissions support
export interface ChannelMessage extends SignedMessage {
  sender_id?: string;      // User ID for registered users
  message_type?: 'text' | 'image' | 'file' | 'system';
  reply_to?: string | undefined;       // Reply to message ID
  attachments?: Array<{
    id: string;
    filename: string;
    original_name: string;
    mime_type: string;
    size: number;
    url: string;
  }>;
}

/**
 * Sign a channel message for sending to NATS
 * Message format: ID|Channel|Nickname|Content|Timestamp|Type
 */
export async function signChannelMessage(
  channel: string,
  nickname: string,
  content: string,
  messageType: 'text' | 'image' | 'file' | 'system' = 'text',
  replyTo?: string
): Promise<ChannelMessage> {
  const privateKey = getPrivateKey();
  const publicKey = getPublicKey();

  if (!privateKey || !publicKey) {
    throw new Error('Not authenticated');
  }

  // Generate message ID and timestamp
  const messageId = crypto.randomUUID();
  const timestamp = Math.floor(Date.now() / 1000);

  // Construct message to sign (must match backend verification)
  // Format: ID|Channel|Nickname|Content|Timestamp|Type|ReplyTo
  const messageParts = [
    messageId,
    channel,
    nickname,
    content,
    timestamp.toString(),
    messageType
  ];

  if (replyTo) {
    messageParts.push(replyTo);
  }

  const message = messageParts.join('|');

  // Sign the message
  const signature = await signMessage(message, privateKey);

  return {
    message_id: messageId,
    channel,
    content,
    timestamp,
    message_type: messageType,
    reply_to: replyTo,
    message_pubkey: publicKey,
    message_signature: signature,
  };
}

// Legacy function for backward compatibility
export async function signChatMessage(
  channel: string,
  nickname: string,
  content: string
): Promise<SignedMessage> {
  return signChannelMessage(channel, nickname, content);
}

