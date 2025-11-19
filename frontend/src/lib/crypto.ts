// Ed25519 crypto utilities for browser
import * as ed25519 from '@noble/ed25519';

/**
 * Generate an Ed25519 key pair
 * Returns hex-encoded public and private keys
 */
export async function generateKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  // Generate random seed for ed25519
  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  
  const privateKey = seed;
  const publicKey = await ed25519.getPublicKeyAsync(privateKey);
  
  return {
    publicKey: bytesToHex(publicKey),
    privateKey: bytesToHex(privateKey),
  };
}

/**
 * Sign a message with a private key
 */
export async function signMessage(message: string, privateKeyHex: string): Promise<string> {
  const privateKeyFull = hexToBytes(privateKeyHex);
  
  // Ed25519 private key from Go is 64 bytes, but @noble/ed25519 needs only the first 32 bytes (seed)
  const privateKeySeed = privateKeyFull.slice(0, 32);
  
  const messageBytes = new TextEncoder().encode(message);
  const signature = await ed25519.signAsync(messageBytes, privateKeySeed);
  
  return bytesToHex(signature);
}

/**
 * Verify a signature
 */
export async function verifySignature(
  message: string,
  signatureHex: string,
  publicKeyHex: string
): Promise<boolean> {
  const signature = hexToBytes(signatureHex);
  const publicKey = hexToBytes(publicKeyHex);
  const messageBytes = new TextEncoder().encode(message);
  
  return await ed25519.verifyAsync(signature, messageBytes, publicKey);
}

/**
 * Derive public key from private key (supports both 32-byte and 64-byte private keys)
 */
export async function derivePublicKey(privateKeyHex: string): Promise<string> {
  const privateKeyFull = hexToBytes(privateKeyHex);
  
  // Check if the private key is valid (32 or 64 bytes)
  if (privateKeyFull.length !== 32 && privateKeyFull.length !== 64) {
    throw new Error('Invalid private key length. Expected 32 or 64 bytes.');
  }
  
  // Use the first 32 bytes (seed) to derive the public key
  const privateKeySeed = privateKeyFull.slice(0, 32);
  const publicKey = await ed25519.getPublicKeyAsync(privateKeySeed);
  
  return bytesToHex(publicKey);
}

/**
 * Convert bytes to hex string
 */
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Convert hex string to bytes
 */
function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
  }
  return bytes;
}

// Storage helpers
const STORAGE_KEY_PRIVATE = 'chat_private_key';
const STORAGE_KEY_PUBLIC = 'chat_public_key';
const STORAGE_KEY_NICKNAME = 'chat_nickname';
const STORAGE_KEY_USER_ID = 'chat_user_id';

export function saveKeys(publicKey: string, privateKey: string, nickname: string, userId: string) {
  localStorage.setItem(STORAGE_KEY_PUBLIC, publicKey);
  localStorage.setItem(STORAGE_KEY_PRIVATE, privateKey);
  localStorage.setItem(STORAGE_KEY_NICKNAME, nickname);
  localStorage.setItem(STORAGE_KEY_USER_ID, userId);
}

export function getPrivateKey(): string | null {
  return localStorage.getItem(STORAGE_KEY_PRIVATE);
}

export function getPublicKey(): string | null {
  return localStorage.getItem(STORAGE_KEY_PUBLIC);
}

export function getNickname(): string | null {
  return localStorage.getItem(STORAGE_KEY_NICKNAME);
}

export function getUserId(): string | null {
  return localStorage.getItem(STORAGE_KEY_USER_ID);
}

export function clearKeys() {
  localStorage.removeItem(STORAGE_KEY_PRIVATE);
  localStorage.removeItem(STORAGE_KEY_PUBLIC);
  localStorage.removeItem(STORAGE_KEY_NICKNAME);
  localStorage.removeItem(STORAGE_KEY_USER_ID);
}

export function hasKeys(): boolean {
  return !!getPrivateKey() && !!getPublicKey() && !!getNickname();
}

