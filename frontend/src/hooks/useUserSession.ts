// User Session Management Hook
// Manages user sessions with temporary NATS channels for saved messages and notifications

import { useState, useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '@/lib/api';
import { logger } from '@/lib/logger';
import { getNATSClient, type NATSMessage, type NATSClient } from '@/lib/nats';

export interface UserSession {
  id: string;
  user_id: string;
  pubkey: string;
  nats_channel: string;
  is_active: boolean;
  created_at: string;
  expires_at: string;
  last_active: string;
}

export interface SessionCreateRequest {
  user_agent?: string;
}

export interface SystemNotification {
  id: string;
  content: string;
  type: 'info' | 'warning' | 'error' | 'success';
  priority: 'low' | 'medium' | 'high';
  read: boolean;
  created_at: string;
  read_at?: string;
  action_url?: string;
}

export interface NotificationListResponse {
  notifications: SystemNotification[];
  total: number;
  unread_count: number;
}

interface UseUserSessionReturn {
  // Session state
  session: UserSession | null;
  isLoading: boolean;
  error: string | null;

  // Session actions
  createSession: (userAgent?: string) => Promise<UserSession | null>;
  getCurrentSession: () => Promise<UserSession | null>;
  refreshSession: () => Promise<boolean>;
  endSession: () => Promise<boolean>;
  getUserSessions: () => Promise<UserSession[]>;

  // NATS integration
  subscribeToSessionChannel: (onMessage: (message: any) => void) => Promise<boolean>;
  unsubscribeFromSessionChannel: () => void;

  // Notifications
  notifications: SystemNotification[];
  unreadCount: number;
  fetchNotifications: (options?: { limit?: number; unreadOnly?: boolean }) => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<boolean>;
  markAllNotificationsRead: () => Promise<boolean>;
  deleteNotification: (notificationId: string) => Promise<boolean>;
}

export function useUserSession(): UseUserSessionReturn {
  const [session, setSession] = useState<UserSession | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Refs for cleanup
  const natsSubscriptionRef = useRef<string | null>(null);
  const messageHandlerRef = useRef<((message: any) => void) | null>(null);
  const natsClientRef = useRef<NATSClient | null>(null);

  // Clear error helper
  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // Create a new session
  const createSession = useCallback(async (userAgent?: string): Promise<UserSession | null> => {
    setIsLoading(true);
    clearError();

    try {
      const request: SessionCreateRequest = {};
      if (userAgent) {
        request.user_agent = userAgent;
      } else {
        request.user_agent = navigator.userAgent;
      }

      const response = await apiRequest<{
        id: string;
        user_id: string;
        pubkey: string;
        nats_channel: string;
        is_active: boolean;
        created_at: string;
        expires_at: string;
        last_active: string;
      }>({
        method: 'POST',
        path: '/auth/session',
        body: request,
      });

      const newSession: UserSession = {
        id: response.id,
        user_id: response.user_id,
        pubkey: response.pubkey,
        nats_channel: response.nats_channel,
        is_active: response.is_active,
        created_at: response.created_at,
        expires_at: response.expires_at,
        last_active: response.last_active,
      };

      setSession(newSession);
      logger.log('[UserSession] Created new session:', newSession.id);

      // Show success notification
      toast.success('Session created successfully', {
        description: `Session ID: ${newSession.id.substring(0, 8)}...`,
        position: 'top-right',
      });

      // Auto-subscribe to session channel
      if (messageHandlerRef.current) {
        subscribeToSessionChannel(messageHandlerRef.current);
      }

      return newSession;
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to create session';
      setError(errorMessage);
      logger.error('[UserSession] Failed to create session:', err);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [clearError]);

  // Get current session
  const getCurrentSession = useCallback(async (): Promise<UserSession | null> => {
    setIsLoading(true);
    clearError();

    try {
      const response = await apiRequest<{
        id: string;
        user_id: string;
        pubkey: string;
        nats_channel: string;
        is_active: boolean;
        created_at: string;
        expires_at: string;
        last_active: string;
      }>({
        method: 'GET',
        path: '/auth/session',
      });

      const currentSession: UserSession = {
        id: response.id,
        user_id: response.user_id,
        pubkey: response.pubkey,
        nats_channel: response.nats_channel,
        is_active: response.is_active,
        created_at: response.created_at,
        expires_at: response.expires_at,
        last_active: response.last_active,
      };

      setSession(currentSession);
      logger.log('[UserSession] Retrieved current session:', currentSession.id);

      return currentSession;
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to get current session';
      setError(errorMessage);
      logger.error('[UserSession] Failed to get current session:', err);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [clearError]);

  // Refresh session
  const refreshSession = useCallback(async (): Promise<boolean> => {
    if (!session) return false;

    setIsLoading(true);
    clearError();

    try {
      const response = await apiRequest<{
        message: string;
        session_id: string;
        expires_at: string;
      }>({
        method: 'POST',
        path: '/auth/session/refresh',
      });

      // Update session with new expiration
      const updatedSession = {
        ...session,
        expires_at: response.expires_at,
        last_active: new Date().toISOString(),
      };

    setSession(updatedSession);
      logger.log('[UserSession] Refreshed session:', updatedSession.id);

      // Show refresh notification
      toast.info('Session refreshed', {
        description: `Session extended to ${new Date(updatedSession.expires_at).toLocaleString()}`,
        position: 'top-right',
      });

      return true;
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to refresh session';
      setError(errorMessage);
      logger.error('[UserSession] Failed to refresh session:', err);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [session, clearError]);

  // End session
  const endSession = useCallback(async (): Promise<boolean> => {
    if (!session) return false;

    setIsLoading(true);
    clearError();

    try {
      // Unsubscribe from NATS channel first
      unsubscribeFromSessionChannel();

      const response = await apiRequest<{
        message: string;
        session_id: string;
      }>({
        method: 'DELETE',
        path: '/auth/session',
      });

      setSession(null);
      logger.log('[UserSession] Ended session:', session.id);

      // Show session ended notification
      toast.info('Session ended', {
        description: 'You have been logged out successfully',
        position: 'top-right',
      });

      return true;
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to end session';
      setError(errorMessage);
      logger.error('[UserSession] Failed to end session:', err);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [session, clearError]);

  // Get all user sessions
  const getUserSessions = useCallback(async (): Promise<UserSession[]> => {
    setIsLoading(true);
    clearError();

    try {
      const response = await apiRequest<UserSession[]>({
        method: 'GET',
        path: '/auth/sessions',
      });

      logger.log('[UserSession] Retrieved user sessions:', response.length);
      return response;
    } catch (err: any) {
      const errorMessage = err.message || 'Failed to get user sessions';
      setError(errorMessage);
      logger.error('[UserSession] Failed to get user sessions:', err);
      return [];
    } finally {
      setIsLoading(false);
    }
  }, [clearError]);

  // Subscribe to session NATS channel
  const subscribeToSessionChannel = useCallback(async (onMessage: (message: any) => void): Promise<boolean> => {
    if (!session?.nats_channel) {
      logger.warn('[UserSession] No session channel available for subscription');
      return false;
    }

    try {
      // Store message handler
      messageHandlerRef.current = onMessage;

      // Get or create NATS client
      if (!natsClientRef.current) {
        natsClientRef.current = getNATSClient({
          url: 'ws://localhost:8222', // NATS WebSocket endpoint
          reconnect: true,
          maxReconnectAttempts: 5,
          reconnectTimeInMs: 3000,
        });

        // Connect to NATS if not already connected
        if (!natsClientRef.current.isConnected()) {
          await natsClientRef.current.connect();
        }
      }

      // Subscribe to the temporary channel for saved messages and notifications
      const subjectPattern = `temp.${session.user_id}.>`; // Subscribe to all temp channels for this user

      const subscriptionId = natsClientRef.current.subscribe({
        subject: subjectPattern,
        callback: (message: NATSMessage) => {
          logger.log('[UserSession] Received message from:', message.subject, 'data:', message.data);

          // Handle different message types
          if (message.subject.includes('saved_message')) {
            // Handle saved message updates
            onMessage({
              type: 'saved_message',
              data: message.data,
            });
          } else if (message.subject.includes('system_notification')) {
            // Handle system notifications
            onMessage({
              type: 'system_notification',
              data: message.data,
            });

            // Also update notifications state if it's a new notification
            if (message.data && message.data.content) {
              const newNotification: SystemNotification = {
                id: message.data.notificationId || `temp_${Date.now()}`,
                content: message.data.content,
                type: message.data.type || 'info',
                priority: message.data.priority || 'medium',
                read: false,
                created_at: new Date().toISOString(),
                action_url: message.data.actionUrl,
              };

              setNotifications(prev => [newNotification, ...prev]);
              setUnreadCount(prev => prev + 1);
            }
          }
        },
        error: (error) => {
          logger.error('[UserSession] NATS subscription error:', error);
          toast.error('Real-time connection error', {
            description: 'Please refresh the page',
          });
        },
      });

      natsSubscriptionRef.current = subscriptionId;

      // Show success notification
      toast.success('Connected to real-time updates', {
        description: 'You will receive live notifications',
        position: 'top-right',
      });

      logger.log('[UserSession] Subscribed to session channel pattern:', subjectPattern);
      return true;
    } catch (err: any) {
      logger.error('[UserSession] Failed to subscribe to session channel:', err);
      toast.error('Failed to connect to real-time updates', {
        description: err.message,
      });
      return false;
    }
  }, [session]);

  // Unsubscribe from session NATS channel
  const unsubscribeFromSessionChannel = useCallback(() => {
    if (natsSubscriptionRef.current && natsClientRef.current) {
      try {
        natsClientRef.current.unsubscribe(natsSubscriptionRef.current);
        natsSubscriptionRef.current = null;
        logger.log('[UserSession] Unsubscribed from session channel');

        // Show disconnection notification
        toast.info('Disconnected from real-time updates', {
          position: 'top-right',
          duration: 2000,
        });
      } catch (err: any) {
        logger.error('[UserSession] Failed to unsubscribe from session channel:', err);
      }
    }
    messageHandlerRef.current = null;

    // Don't destroy the NATS client here, just unsubscribe
    // The client will be cleaned up in the cleanup effect
  }, []);

  // Fetch notifications
  const fetchNotifications = useCallback(async (options?: { limit?: number; unreadOnly?: boolean }) => {
    try {
      const params = new URLSearchParams();
      if (options?.limit) params.append('limit', options.limit.toString());
      if (options?.unreadOnly) params.append('unread_only', 'true');

      const path = `/notifications${params.toString() ? '?' + params.toString() : ''}`;
      const response = await apiRequest<NotificationListResponse>({
        method: 'GET',
        path,
      });

      setNotifications(response.notifications);
      setUnreadCount(response.unread_count);

      logger.log('[UserSession] Fetched notifications:', response.notifications.length, 'unread:', response.unread_count);
    } catch (err: any) {
      logger.error('[UserSession] Failed to fetch notifications:', err);
    }
  }, []);

  // Mark notification as read
  const markNotificationRead = useCallback(async (notificationId: string): Promise<boolean> => {
    try {
      await apiRequest({
        method: 'POST',
        path: `/notifications/${notificationId}/read`,
      });

      // Update local state
      setNotifications(prev =>
        prev.map(notif =>
          notif.id === notificationId
            ? { ...notif, read: true, read_at: new Date().toISOString() }
            : notif
        )
      );
      setUnreadCount(prev => Math.max(0, prev - 1));

      logger.log('[UserSession] Marked notification as read:', notificationId);
      return true;
    } catch (err: any) {
      logger.error('[UserSession] Failed to mark notification as read:', err);
      return false;
    }
  }, []);

  // Mark all notifications as read
  const markAllNotificationsRead = useCallback(async (): Promise<boolean> => {
    try {
      await apiRequest({
        method: 'POST',
        path: '/notifications/read-all',
      });

      // Update local state
      setNotifications(prev =>
        prev.map(notif => ({ ...notif, read: true, read_at: new Date().toISOString() }))
      );
      setUnreadCount(0);

      logger.log('[UserSession] Marked all notifications as read');
      return true;
    } catch (err: any) {
      logger.error('[UserSession] Failed to mark all notifications as read:', err);
      return false;
    }
  }, []);

  // Delete notification
  const deleteNotification = useCallback(async (notificationId: string): Promise<boolean> => {
    try {
      await apiRequest({
        method: 'DELETE',
        path: `/notifications/${notificationId}`,
      });

      // Update local state
      const notification = notifications.find(n => n.id === notificationId);
      setNotifications(prev => prev.filter(notif => notif.id !== notificationId));
      if (notification && !notification.read) {
        setUnreadCount(prev => Math.max(0, prev - 1));
      }

      logger.log('[UserSession] Deleted notification:', notificationId);
      return true;
    } catch (err: any) {
      logger.error('[UserSession] Failed to delete notification:', err);
      return false;
    }
  }, [notifications]);

  // Auto-refresh session periodically
  useEffect(() => {
    if (!session?.is_active) return;

    const refreshInterval = setInterval(() => {
      const expiresAt = new Date(session.expires_at);
      const now = new Date();
      const timeUntilExpiry = expiresAt.getTime() - now.getTime();

      // Refresh if less than 1 hour until expiry
      if (timeUntilExpiry < 60 * 60 * 1000) {
        refreshSession();
      }
    }, 5 * 60 * 1000); // Check every 5 minutes

    return () => clearInterval(refreshInterval);
  }, [session, refreshSession]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      unsubscribeFromSessionChannel();

      // Disconnect NATS client if it exists
      if (natsClientRef.current) {
        natsClientRef.current.disconnect();
        natsClientRef.current = null;
        logger.log('[UserSession] NATS client disconnected');
      }
    };
  }, [unsubscribeFromSessionChannel]);

  return {
    // Session state
    session,
    isLoading,
    error,

    // Session actions
    createSession,
    getCurrentSession,
    refreshSession,
    endSession,
    getUserSessions,

    // NATS integration
    subscribeToSessionChannel,
    unsubscribeFromSessionChannel,

    // Notifications
    notifications,
    unreadCount,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  };
}