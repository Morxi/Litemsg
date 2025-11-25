// NATS WebSocket Client for Frontend
// Handles real-time communication with NATS server via WebSocket

export interface NATSMessage {
  subject: string;
  data: any;
  timestamp?: number;
  stream?: string;
  seq?: number;
}

export interface NATSConnectionOptions {
  url?: string;
  reconnect?: boolean;
  maxReconnectAttempts?: number;
  reconnectTimeInMs?: number;
  timeout?: number;
  token?: string;
  user?: string;
  pass?: string;
}

export interface SubscriptionOptions {
  subject: string;
  queue?: string;
  callback: (message: NATSMessage) => void;
  error?: (error: Error) => void;
}

class NATSClient {
  private ws: WebSocket | null = null;
  private options: Required<NATSConnectionOptions>;
  private subscriptions: Map<string, SubscriptionOptions> = new Map();
  private reconnectAttempts = 0;
  private isConnecting = false;
  private isDestroyed = false;
  private heartbeatInterval?: NodeJS.Timeout;
  private pendingRequests: Map<string, { resolve: Function; reject: Function; timeout: NodeJS.Timeout }> = new Map();
  private requestIdCounter = 0;

  constructor(options: NATSConnectionOptions = {}) {
    this.options = {
      url: options.url || `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/api/ws/proxy`,
      reconnect: options.reconnect ?? true,
      maxReconnectAttempts: options.maxReconnectAttempts ?? 10,
      reconnectTimeInMs: options.reconnectTimeInMs ?? 2000,
      timeout: options.timeout ?? 5000,
      token: options.token || '',
      user: options.user || '',
      pass: options.pass || '',
    };
  }

  /**
   * Connect to NATS WebSocket server
   */
  async connect(): Promise<void> {
    if (this.isConnecting || (this.ws && this.ws.readyState === WebSocket.OPEN)) {
      return;
    }

    if (this.isDestroyed) {
      throw new Error('Client has been destroyed');
    }

    this.isConnecting = true;

    return new Promise((resolve, reject) => {
      try {
        const wsUrl = this.buildWebSocketUrl();
        this.ws = new WebSocket(wsUrl);

        const timeout = setTimeout(() => {
          if (this.ws) {
            this.ws.close();
          }
          reject(new Error('Connection timeout'));
          this.isConnecting = false;
        }, this.options.timeout);

        this.ws.onopen = () => {
          clearTimeout(timeout);
          this.isConnecting = false;
          this.reconnectAttempts = 0;

          console.log('[NATSClient] Connected to NATS WebSocket');
          this.startHeartbeat();

          // Resubscribe to all subjects after reconnection
          this.resubscribeAll();

          resolve();
        };

        this.ws.onmessage = (event) => {
          try {
            const message = this.parseMessage(event.data);
            this.handleMessage(message);
          } catch (error) {
            console.error('[NATSClient] Failed to parse message:', error);
          }
        };

        this.ws.onclose = () => {
          clearTimeout(timeout);
          this.isConnecting = false;
          this.stopHeartbeat();

          console.log('[NATSClient] Disconnected from NATS WebSocket');

          if (this.options.reconnect && !this.isDestroyed) {
            this.attemptReconnect();
          }
        };

        this.ws.onerror = (error) => {
          clearTimeout(timeout);
          console.error('[NATSClient] WebSocket error:', error);

          if (!this.isConnecting) {
            reject(new Error('WebSocket connection failed'));
          }
        };

      } catch (error) {
        this.isConnecting = false;
        reject(error);
      }
    });
  }

  /**
   * Disconnect from NATS server
   */
  disconnect(): void {
    this.isDestroyed = true;
    this.isConnecting = false;
    this.stopHeartbeat();

    // Clear pending requests
    for (const [requestId, { timeout, reject }] of this.pendingRequests) {
      clearTimeout(timeout);
      reject(new Error('Connection closed'));
    }
    this.pendingRequests.clear();

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.subscriptions.clear();
    console.log('[NATSClient] Disconnected and cleaned up');
  }

  /**
   * Subscribe to a NATS subject
   */
  async subscribe(options: SubscriptionOptions): Promise<string> {
    const subscriptionId = `${options.subject}_${Date.now()}_${Math.random()}`;
    this.subscriptions.set(subscriptionId, options);

    if (this.isConnected()) {
      try {
        await this.sendSubscriptionMessage(options.subject, options.queue);
        console.log('[NATSClient] Subscribed to:', options.subject);
      } catch (error) {
        // Remove subscription if failed
        this.subscriptions.delete(subscriptionId);
        throw error;
      }
    } else {
      console.log('[NATSClient] Queued subscription to:', options.subject);
    }

    return subscriptionId;
  }

  /**
   * Unsubscribe from a NATS subject
   */
  async unsubscribe(subscriptionId: string): Promise<void> {
    const subscription = this.subscriptions.get(subscriptionId);
    if (subscription) {
      this.subscriptions.delete(subscriptionId);

      if (this.isConnected()) {
        try {
          await this.sendUnsubscribeMessage(subscription.subject);
          console.log('[NATSClient] Unsubscribed from:', subscription.subject);
        } catch (error) {
          console.error('[NATSClient] Unsubscribe failed:', error);
          // Don't rethrow, just log the error since client is unsubscribing anyway
        }
      }
    }
  }

  /**
   * Publish a message to a NATS subject
   */
  async publish(subject: string, data: any): Promise<void> {
    if (!this.isConnected()) {
      throw new Error('Not connected to WebSocket proxy');
    }

    const message = {
      type: 'pub',
      subject,
      data: typeof data === 'string' ? data : JSON.stringify(data),
      timestamp: Date.now(),
    };

    return this.sendRequestWithResponse(message).then(() => {
      // Publish successful
    });
  }

  /**
   * Check if connected to NATS server
   */
  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  /**
   * Get connection status
   */
  getConnectionStatus(): 'connecting' | 'connected' | 'disconnected' | 'error' {
    if (this.isConnecting) return 'connecting';
    if (this.isConnected()) return 'connected';
    if (this.ws?.readyState === WebSocket.CLOSED) return 'disconnected';
    return 'error';
  }

  private buildWebSocketUrl(): string {
    // For WebSocket proxy, we don't need to add auth params to URL
    // The proxy server handles authentication internally
    return this.options.url;
  }

  private generateRequestId(): string {
    return `req_${Date.now()}_${++this.requestIdCounter}`;
  }

  private sendRequestWithResponse(message: any, timeout: number = 5000): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.isConnected()) {
        reject(new Error('Not connected to WebSocket proxy'));
        return;
      }

      const requestId = message.request_id || this.generateRequestId();
      message.request_id = requestId;

      const timeoutHandle = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error('Request timeout'));
      }, timeout);

      this.pendingRequests.set(requestId, { resolve, reject, timeout: timeoutHandle });

      this.ws!.send(JSON.stringify(message));
    });
  }

  private parseMessage(data: string): any {
    return JSON.parse(data);
  }

  private handleMessage(message: any): void {
    // Handle different message types from WebSocket proxy
    switch (message.type) {
      case 'msg':
        this.handleNATSMessage(message);
        break;
      case 'sub':
      case 'unsub':
      case 'pub':
        this.handleResponse(message);
        break;
      case 'error':
        this.handleError(message);
        break;
      case 'ping':
        this.handlePing(message);
        break;
      case 'pong':
        // Pong response, update connection status
        break;
      default:
        console.warn('[NATSClient] Unknown message type:', message.type);
    }
  }

  private handleNATSMessage(message: any): void {
    let processedData = message.data;

    // Handle base64 encoded WSJson messages
    if (typeof message.data === 'string' && message.data.startsWith('ey')) {
      try {
        console.log('[NATSClient] Detected Base64 encoded data, decoding...');
        const decodedData = atob(message.data);
        console.log('[NATSClient] Base64 decoded successfully, length:', decodedData.length);

        // Check if decoded data is valid JSON
        try {
          JSON.parse(decodedData);
          processedData = decodedData;
          console.log('[NATSClient] JSON parsed successfully from Base64');
        } catch (jsonError) {
          // If it's not valid JSON, keep the decoded plain text
          processedData = decodedData;
          console.log('[NATSClient] Decoded data is plain text, not JSON');
        }
      } catch (e) {
        console.error('[NATSClient] Failed to decode Base64 message data:', e);
        // Keep original data if decoding fails
      }
    }

    const natsMessage: NATSMessage = {
      subject: message.subject,
      data: processedData,
      timestamp: message.timestamp,
      stream: message.stream,
      seq: message.seq,
    };

    // Find matching subscriptions
    for (const [id, subscription] of this.subscriptions) {
      if (this.subjectMatches(natsMessage.subject, subscription.subject)) {
        try {
          subscription.callback(natsMessage);
        } catch (error) {
          console.error('[NATSClient] Error in subscription callback:', error);
          if (subscription.error) {
            subscription.error(error as Error);
          }
        }
      }
    }
  }

  private handleResponse(message: any): void {
    const requestId = message.request_id;
    if (requestId && this.pendingRequests.has(requestId)) {
      const { resolve, timeout } = this.pendingRequests.get(requestId)!;
      clearTimeout(timeout);
      this.pendingRequests.delete(requestId);
      resolve(message);
    }
  }

  private handleError(message: any): void {
    const requestId = message.request_id;
    if (requestId && this.pendingRequests.has(requestId)) {
      const { reject, timeout } = this.pendingRequests.get(requestId)!;
      clearTimeout(timeout);
      this.pendingRequests.delete(requestId);
      reject(new Error(message.error || 'Unknown error'));
    } else {
      console.error('[NATSClient] WebSocket proxy error:', message.error);
    }
  }

  private handlePing(message: any): void {
    // Respond to ping with pong
    if (this.isConnected()) {
      this.ws!.send(JSON.stringify({
        type: 'pong',
        request_id: message.request_id,
        timestamp: Date.now(),
      }));
    }
  }

  private subjectMatches(messageSubject: string, subscriptionPattern: string): boolean {
    // Simple wildcard matching for now
    // In a full implementation, this would support NATS subject wildcards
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

  private sendSubscriptionMessage(subject: string, queue?: string): Promise<void> {
    if (!this.isConnected()) {
      return Promise.reject(new Error('Not connected to WebSocket proxy'));
    }

    const message: any = {
      type: 'sub',
      subject,
    };

    if (queue) {
      message.queue = queue;
    }

    return this.sendRequestWithResponse(message).then(() => {
      // Subscription successful
    });
  }

  private sendUnsubscribeMessage(subject: string): Promise<void> {
    if (!this.isConnected()) {
      return Promise.reject(new Error('Not connected to WebSocket proxy'));
    }

    return this.sendRequestWithResponse({
      type: 'unsub',
      subject,
    }).then(() => {
      // Unsubscription successful
    });
  }

  private async resubscribeAll(): Promise<void> {
    for (const subscription of this.subscriptions.values()) {
      try {
        await this.sendSubscriptionMessage(subscription.subject, subscription.queue);
      } catch (error) {
        console.error('[NATSClient] Failed to resubscribe to:', subscription.subject, error);
      }
    }
  }

  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      if (this.isConnected()) {
        // Send ping to WebSocket proxy
        this.ws!.send(JSON.stringify({
          type: 'ping',
          timestamp: Date.now(),
        }));
      }
    }, 30000); // 30 seconds
  }

  private stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = undefined;
    }
  }

  private attemptReconnect(): void {
    if (this.reconnectAttempts >= this.options.maxReconnectAttempts) {
      console.error('[NATSClient] Max reconnect attempts reached');
      return;
    }

    this.reconnectAttempts++;
    console.log(`[NATSClient] Attempting to reconnect (${this.reconnectAttempts}/${this.options.maxReconnectAttempts})`);

    setTimeout(() => {
      if (!this.isDestroyed) {
        this.connect().catch((error) => {
          console.error('[NATSClient] Reconnect failed:', error);
        });
      }
    }, this.options.reconnectTimeInMs);
  }
}

// Singleton instance for the application
let natsClient: NATSClient | null = null;

export function getNATSClient(options?: NATSConnectionOptions): NATSClient {
  if (!natsClient) {
    natsClient = new NATSClient(options);
  }
  return natsClient;
}

export function destroyNATSClient(): void {
  if (natsClient) {
    natsClient.disconnect();
    natsClient = null;
  }
}

export { NATSClient };