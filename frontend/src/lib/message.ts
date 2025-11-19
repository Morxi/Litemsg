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

/**
 * Sign a message for sending to NATS
 * Message format: ID|Channel|Nickname|Content|Timestamp
 */
export async function signChatMessage(
  channel: string,
  nickname: string,
  content: string
): Promise<SignedMessage> {
  const privateKey = getPrivateKey();
  const publicKey = getPublicKey();

  if (!privateKey || !publicKey) {
    throw new Error('Not authenticated');
  }

  // Generate message ID and timestamp
  const messageId = crypto.randomUUID();
  const timestamp = Math.floor(Date.now() / 1000);

  // Construct message to sign (must match backend verification)
  // Format: ID|Channel|Nickname|Content|Timestamp
  const message = `${messageId}|${channel}|${nickname}|${content}|${timestamp}`;

  // Sign the message
  const signature = await signMessage(message, privateKey);

  return {
    message_id: messageId,
    channel,
    content,
    timestamp,
    message_pubkey: publicKey,
    message_signature: signature,
  };
}

