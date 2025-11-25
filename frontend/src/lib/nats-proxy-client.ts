// NATS Proxy Client - Uses our WebSocket proxy instead of direct NATS connection
// This replaces the nats.ws library with our custom WebSocket implementation

import { generateUUID } from '@/lib/utils';
import type { NATSMessage } from './nats';

type PublishPayload = string | Record<string, unknown>;

type ProxyEnvelope = {
    type: string;
    request_id?: string;
    [key: string]: unknown;
};

type PendingRequest = {
    resolve: (value: ProxyEnvelope) => void;
    reject: (reason?: unknown) => void;
    timeout: ReturnType<typeof setTimeout>;
};

type ParsedNatsData = Partial<Message> & {
    sender_nickname?: string;
    sender_pubkey?: string;
    type?: Message['sender_type'];
};

export interface Message {
    id: string;
    channel: string;
    nickname: string;
    content: string;
    timestamp: string;
    pubkey?: string;
    edited?: boolean;
    is_mention?: boolean;
    is_private?: boolean;
    sender_type?: 'user' | 'bot' | 'system';
    message_type?: string;
    signature?: string;
    site_host?: string;
    reply_to?: string;
}

export interface SavedMessage {
    id: string;
    messageId: string;
    channelId: string;
    channelName: string;
    senderNickname: string;
    senderPubkey?: string;
    content: string;
    messageType: 'text' | 'image' | 'file' | 'system';
    originalTimestamp: string;
    savedTimestamp: string;
    edited?: boolean;
}

export interface NatsConnectionStatus {
    type: 'connecting' | 'connected' | 'disconnected' | 'error' | 'reconnecting';
    message: string;
    lastError?: string;
}

export interface ProxyNatsConnection {
    status: NatsConnectionStatus;
    isConnected: boolean;
    subscriptions: Map<string, (msg: Message) => void>;
    publish: (subject: string, data: PublishPayload) => Promise<void>;
    subscribe: (subject: string, callback: (msg: Message) => void) => Promise<string>;
    unsubscribe: (subject: string, sid?: string) => Promise<void>;
    close: () => Promise<void>;
    closed: boolean;
}

class NATSProxyConnection implements ProxyNatsConnection {
    public status: NatsConnectionStatus = { type: 'disconnected', message: 'Not connected' };
    public isConnected = false;
    public closed = false;

    private ws: WebSocket | null = null;
    public subscriptions = new Map<string, (msg: Message) => void>();
    private reconnectAttempts = 0;
    private maxReconnectAttempts = 10;
    private reconnectDelay = 2000;
    private wsUrl: string;
    private requestPromises = new Map<string, PendingRequest>();
    private requestIdCounter = 0;

    constructor(wsUrl?: string) {
        this.wsUrl = wsUrl || `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/api/ws/proxy`;
    }

    async connect(): Promise<void> {
        if (this.isConnected && this.ws) {
            return;
        }

        return new Promise((resolve, reject) => {
            try {
                this.status = { type: 'connecting', message: 'Connecting to NATS proxy...' };

                this.ws = new WebSocket(this.wsUrl);

                const timeout = setTimeout(() => {
                    this.ws?.close();
                    reject(new Error('Connection timeout'));
                }, 10000);

                this.ws.onopen = () => {
                    clearTimeout(timeout);
                    this.status = { type: 'connected', message: 'Connected to NATS proxy' };
                    this.isConnected = true;
                    this.reconnectAttempts = 0;
                    console.log('[NATSProxy] Connected to NATS proxy');
                    resolve();
                };

                this.ws.onmessage = (event) => {
                    try {
                        this.handleMessage(event.data);
                    } catch (error) {
                        console.error('[NATSProxy] Failed to parse message:', error);
                    }
                };

                this.ws.onclose = (event) => {
                    clearTimeout(timeout);
                    this.status = { type: 'disconnected', message: 'Disconnected from NATS proxy' };
                    this.isConnected = false;
                    console.log('[NATSProxy] Disconnected from NATS proxy:', event.code, event.reason);

                    if (!this.closed && this.reconnectAttempts < this.maxReconnectAttempts) {
                        this.attemptReconnect();
                    }
                };

                this.ws.onerror = (error) => {
                    clearTimeout(timeout);
                    this.status = { type: 'error', message: 'Connection error', lastError: error.toString() };
                    console.error('[NATSProxy] WebSocket error:', error);

                    if (!this.isConnected) {
                        reject(new Error('Failed to connect to NATS proxy'));
                    }
                };

            } catch (error) {
                reject(error);
            }
        });
    }

    private handleMessage(message: string): void {
        const parsed = JSON.parse(message);

        if (!this.isProxyEnvelope(parsed)) {
            console.warn('[NATSProxy] Received message without a valid type:', parsed);
            return;
        }

        const msg = parsed;

        switch (msg.type) {
            case 'msg': {
                if (!this.isNatsMessage(msg)) {
                    console.warn('[NATSProxy] Received NATS message without subject/data:', msg);
                    break;
                }

                const natsMsg: NATSMessage = msg;
                // Handle NATS message from proxy
                if (natsMsg.subject && natsMsg.data) {
                    console.log('[NATSProxy] Processing msg:', {
                        subject: natsMsg.subject,
                        dataLength: natsMsg.data.length,
                        dataStartsWith: natsMsg.data.substring(0, 10)
                    });

                    let natsMsgData: ParsedNatsData = {};
                    let isBase64 = false;
                    try {
                        // Check if data is Base64 encoded (starts with 'ey')
                        if (typeof natsMsg.data === 'string' && natsMsg.data.startsWith('ey')) {
                            console.log('[NATSProxy] Detected Base64 encoded data, decoding...');
                            isBase64 = true;
                            // Try to decode Base64
                            const decodedData = atob(natsMsg.data);
                            console.log('[NATSProxy] Base64 decoded successfully, length:', decodedData.length);

                            // Check if decoded data is valid JSON
                            try {
                                natsMsgData = JSON.parse(decodedData) as ParsedNatsData;
                                console.log('[NATSProxy] JSON parsed successfully from Base64');
                            } catch {
                                // If it's not valid JSON, treat as plain text content
                                natsMsgData = { content: decodedData };
                                console.log('[NATSProxy] Decoded data is plain text, wrapped in content object');
                            }
                        } else {
                            console.log('[NATSProxy] Processing regular JSON data');
                            // Handle regular JSON string or object
                            try {
                                if (typeof natsMsg.data === 'string') {
                                    natsMsgData = JSON.parse(natsMsg.data) as ParsedNatsData;
                                } else if (typeof natsMsg.data === 'object' && natsMsg.data !== null) {
                                    natsMsgData = natsMsg.data as ParsedNatsData;
                                } else {
                                    natsMsgData = { content: String(natsMsg.data ?? '') };
                                }
                                console.log('[NATSProxy] JSON parsed successfully from regular data');
                            } catch {
                                // If it's not valid JSON, treat as plain text content
                                natsMsgData = { content: String(natsMsg.data ?? '') };
                                console.log('[NATSProxy] Regular data is plain text, wrapped in content object');
                            }
                        }
                    } catch (e) {
                        console.error('[NATSProxy] Failed to parse message data:', e, {
                            isBase64,
                            dataType: typeof natsMsg.data,
                            dataLength: natsMsg.data.length,
                            dataPreview: natsMsg.data.substring(0, 100)
                        });
                        natsMsgData = { content: natsMsg.data };
                    }

                    // Extract channel from subject (chat.channelId -> channelId)
                    const channelMatch = natsMsg.subject.match(/^chat\.(.+)$/);
                    const channelId = channelMatch ? channelMatch[1] : natsMsg.subject;

                    const nickname = typeof natsMsgData.nickname === 'string'
                        ? natsMsgData.nickname
                        : typeof natsMsgData.sender_nickname === 'string'
                            ? natsMsgData.sender_nickname
                            : 'Anonymous';
                    const content = typeof natsMsgData.content === 'string' ? natsMsgData.content : '';
                    const timestamp = typeof natsMsgData.timestamp === 'string' ? natsMsgData.timestamp : new Date().toISOString();
                    const senderType = this.isValidSenderType(natsMsgData.sender_type)
                        ? natsMsgData.sender_type
                        : this.isValidSenderType(natsMsgData.type)
                            ? natsMsgData.type
                            : 'user';
                    const pubkey = typeof natsMsgData.pubkey === 'string'
                        ? natsMsgData.pubkey
                        : typeof natsMsgData.sender_pubkey === 'string'
                            ? natsMsgData.sender_pubkey
                            : undefined;
                    const messageType = typeof natsMsgData.message_type === 'string'
                        ? natsMsgData.message_type
                        : typeof natsMsgData.type === 'string'
                            ? natsMsgData.type
                            : 'text';

                    const mappedMessage: Message = {
                        id: typeof natsMsgData.id === 'string' ? natsMsgData.id : generateUUID(),
                        channel: channelId,
                        nickname,
                        content,
                        timestamp,
                        sender_type: senderType,
                        message_type: messageType
                    };

                    if (pubkey) {
                        mappedMessage.pubkey = pubkey;
                    }

                    if (typeof natsMsgData.edited === 'boolean') {
                        mappedMessage.edited = natsMsgData.edited;
                    }

                    if (typeof natsMsgData.signature === 'string') {
                        mappedMessage.signature = natsMsgData.signature;
                    }

                    if (typeof natsMsgData.site_host === 'string') {
                        mappedMessage.site_host = natsMsgData.site_host;
                    }

                    if (typeof natsMsgData.reply_to === 'string') {
                        mappedMessage.reply_to = natsMsgData.reply_to;
                    }

                    // Find subscription for this subject
                    for (const [subject, callback] of this.subscriptions) {
                        if (this.subjectMatches(natsMsg.subject, subject)) {
                            try {
                                callback(mappedMessage);
                            } catch (error) {
                                console.error('[NATSProxy] Error in subscription callback:', error);
                            }
                        }
                    }
                }
                break;
            }

            case 'sub':
            case 'unsub':
            case 'pub':
                // Handle operation responses
                if (msg.request_id && this.requestPromises.has(msg.request_id)) {
                    const { resolve, timeout } = this.requestPromises.get(msg.request_id)!;
                    clearTimeout(timeout);
                    this.requestPromises.delete(msg.request_id);
                    resolve(msg);
                }
                break;

            case 'error':
                // Handle error responses
                if (msg.request_id && this.requestPromises.has(msg.request_id)) {
                    const { reject, timeout } = this.requestPromises.get(msg.request_id)!;
                    clearTimeout(timeout);
                    this.requestPromises.delete(msg.request_id);
                    const errorMessage = typeof msg.error === 'string' ? msg.error : 'Unknown error';
                    reject(new Error(errorMessage));
                }
                break;

            case 'ping': {
                // Respond to ping
                const pongMessage: ProxyEnvelope = {
                    type: 'pong',
                    timestamp: Date.now()
                };

                if (msg.request_id) {
                    pongMessage.request_id = msg.request_id;
                }

                this.sendMessage(pongMessage);
                break;
            }

            default:
                console.log('[NATSProxy] Unknown message type:', msg.type);
        }
    }

    async publish(subject: string, data: PublishPayload): Promise<void> {
        if (!this.isConnected || !this.ws) {
            throw new Error('Not connected to NATS proxy');
        }

        const payload = typeof data === 'string' ? data : JSON.stringify(data);

        const message: ProxyEnvelope = {
            type: 'pub',
            subject,
            data: payload,
            timestamp: Date.now()
        };

        await this.sendRequestWithResponse(message);
    }

    async subscribe(subject: string, callback: (msg: Message) => void): Promise<string> {
        if (!this.isConnected || !this.ws) {
            throw new Error('Not connected to NATS proxy');
        }

        // Store subscription callback
        const subscriptionId = `sub_${Date.now()}_${Math.random()}`;
        this.subscriptions.set(subject, callback);

        // Send subscription request
        const message: ProxyEnvelope = {
            type: 'sub',
            subject,
            timestamp: Date.now()
        };

        try {
            await this.sendRequestWithResponse(message);
            console.log('[NATSProxy] Subscribed to:', subject);
            return subscriptionId;
        } catch (error) {
            this.subscriptions.delete(subject);
            throw error;
        }
    }

    async unsubscribe(subject: string, sid?: string): Promise<void> {
        if (!this.isConnected || !this.ws) {
            return;
        }

        void sid;

        // Remove subscription callback
        this.subscriptions.delete(subject);

        // Send unsubscribe request
        const message: ProxyEnvelope = {
            type: 'unsub',
            subject,
            timestamp: Date.now()
        };

        try {
            await this.sendRequestWithResponse(message);
            console.log('[NATSProxy] Unsubscribed from:', subject);
        } catch (error) {
            console.error('[NATSProxy] Unsubscribe failed:', error);
        }
    }

    async close(): Promise<void> {
        this.closed = true;
        this.isConnected = false;

        // Clear pending requests
        for (const [, { timeout, reject }] of this.requestPromises) {
            clearTimeout(timeout);
            reject(new Error('Connection closed'));
        }
        this.requestPromises.clear();

        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }

        this.subscriptions.clear();
        console.log('[NATSProxy] Connection closed');
    }

    private sendMessage(message: ProxyEnvelope): void {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            throw new Error('WebSocket is not open');
        }

        this.ws.send(JSON.stringify(message));
    }

    private sendRequestWithResponse(message: ProxyEnvelope, timeout: number = 5000): Promise<ProxyEnvelope> {
        return new Promise((resolve, reject) => {
            if (!this.isConnected || !this.ws) {
                reject(new Error('Not connected to NATS proxy'));
                return;
            }

            const requestId = message.request_id || `req_${Date.now()}_${++this.requestIdCounter}`;
            message.request_id = requestId;

            const timeoutHandle = setTimeout(() => {
                this.requestPromises.delete(requestId);
                reject(new Error('Request timeout'));
            }, timeout);

            this.requestPromises.set(requestId, { resolve, reject, timeout: timeoutHandle });

            try {
                this.sendMessage(message);
            } catch (error) {
                clearTimeout(timeoutHandle);
                this.requestPromises.delete(requestId);
                reject(error);
            }
        });
    }

    private subjectMatches(messageSubject: string, subscriptionPattern: string): boolean {
        // Simple wildcard matching for NATS subjects
        if (subscriptionPattern.includes('>')) {
            // Handle wildcard
            const basePattern = subscriptionPattern.replace('>', '');
            return messageSubject.startsWith(basePattern);
        } else if (subscriptionPattern.includes('*')) {
            // Handle single-level wildcard
            const patternParts = subscriptionPattern.split('.');
            const messageParts = messageSubject.split('.');

            if (patternParts.length !== messageParts.length) {
                return false;
            }

            return patternParts.every((part, index) =>
                part === '*' || part === messageParts[index]
            );
        }

        return messageSubject === subscriptionPattern;
    }

    private attemptReconnect(): void {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            this.status = {
                type: 'error',
                message: 'Max reconnection attempts reached',
                lastError: `Failed after ${this.maxReconnectAttempts} attempts`
            };
            return;
        }

        this.reconnectAttempts++;
        this.status = {
            type: 'reconnecting',
            message: `Reconnecting... (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`
        };

        console.log(`[NATSProxy] Attempting to reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts})`);

        setTimeout(() => {
            if (!this.closed) {
                this.connect().catch((error) => {
                    console.error('[NATSProxy] Reconnect failed:', error);
                });
            }
        }, this.reconnectDelay);
    }

    private isProxyEnvelope(value: unknown): value is ProxyEnvelope {
        if (!value || typeof value !== 'object') {
            return false;
        }

        const candidate = value as { type?: unknown };
        return typeof candidate.type === 'string';
    }

    private isNatsMessage(value: ProxyEnvelope): value is ProxyEnvelope & Pick<NATSMessage, 'subject' | 'data'> {
        const candidate = value as { subject?: unknown; data?: unknown };
        return typeof candidate.subject === 'string' && 'data' in candidate;
    }

    private isValidSenderType(value: unknown): value is NonNullable<Message['sender_type']> {
        return value === 'user' || value === 'bot' || value === 'system';
    }
}

export async function createNatsProxyConnection(wsUrl?: string): Promise<ProxyNatsConnection> {
    const connection = new NATSProxyConnection(wsUrl);
    await connection.connect();
    return connection;
}

export { NATSProxyConnection };
