"use client"

// System Notifications Component using shadcn/ui sonner
// Displays real-time system notifications with modern toast notifications

import React, { useState, useEffect, useCallback, createContext, useContext, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useUserSession, type SystemNotification } from '@/hooks/useUserSession';
import { logger } from '@/lib/logger';

interface NotificationContextValue {
  showNotification: (content: string, type?: SystemNotification['type'], options?: {
    description?: string;
    action?: {
      label: string;
      onClick: () => void;
    };
    duration?: number;
  }) => void;
  showSuccessNotification: (content: string, description?: string) => void;
  showErrorNotification: (content: string, description?: string) => void;
  showWarningNotification: (content: string, description?: string) => void;
  showInfoNotification: (content: string, description?: string) => void;
  showPromiseNotification: (promise: Promise<any>, options: {
    loading: string;
    success: (data: any) => string;
    error: string;
  }) => void;
  unreadCount: number;
  markAllAsRead: () => void;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

interface SystemNotificationsProviderProps {
  children: ReactNode;
  enableBrowserNotifications?: boolean;
}

export function SystemNotificationsProvider({
  children,
  enableBrowserNotifications = true
}: SystemNotificationsProviderProps) {
  const {
    notifications,
    unreadCount,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  } = useUserSession();

  const [permission, setPermission] = useState<NotificationPermission>('default');

  // Request browser notification permission
  useEffect(() => {
    if (!enableBrowserNotifications || !('Notification' in window)) {
      return;
    }

    if (Notification.permission === 'default') {
      Notification.requestPermission().then((perm) => {
        setPermission(perm);
        logger.log('[SystemNotifications] Browser notification permission:', perm);
      });
    } else {
      setPermission(Notification.permission);
    }
  }, [enableBrowserNotifications]);

  // Fetch notifications on mount
  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  // Handle new notifications and show them as toasts
  useEffect(() => {
    const unreadNotifications = notifications.filter(n => !n.read);

    // Only show toast for the newest unread notification
    if (unreadNotifications.length > 0) {
      const latestNotification = unreadNotifications[unreadNotifications.length - 1];

      // Determine toast options based on notification type
      const toastOptions: any = {
        duration: latestNotification.priority === 'high' ? 8000 : 4000,
        position: 'top-right' as const,
      };

      // Add action if there's an action URL
      if (latestNotification.action_url) {
        toastOptions.action = {
          label: 'View Details',
          onClick: () => {
            window.open(latestNotification.action_url, '_blank', 'noopener,noreferrer');
          },
        };
      }

      // Show toast based on notification type
      switch (latestNotification.type) {
        case 'success':
          toast.success(latestNotification.content, {
            ...toastOptions,
            description: formatNotificationTime(latestNotification.created_at),
          });
          break;
        case 'error':
          toast.error(latestNotification.content, {
            ...toastOptions,
            description: formatNotificationTime(latestNotification.created_at),
          });
          break;
        case 'warning':
          toast.warning(latestNotification.content, {
            ...toastOptions,
            description: formatNotificationTime(latestNotification.created_at),
          });
          break;
        case 'info':
        default:
          toast.info(latestNotification.content, {
            ...toastOptions,
            description: formatNotificationTime(latestNotification.created_at),
          });
          break;
      }

      // Show browser notification if permission granted and page is hidden
      if (
        enableBrowserNotifications &&
        permission === 'granted' &&
        document.visibilityState === 'hidden'
      ) {
        const browserNotification = new Notification('LiteMsg', {
          body: latestNotification.content,
          icon: '/favicon.ico',
          tag: latestNotification.id,
          requireInteraction: latestNotification.priority === 'high',
        });

        browserNotification.onclick = () => {
          window.focus();
          browserNotification.close();
        };

        // Auto-close after 5 seconds for non-high priority
        if (latestNotification.priority !== 'high') {
          setTimeout(() => {
            browserNotification.close();
          }, 5000);
        }
      }
    }
  }, [notifications, permission, enableBrowserNotifications]);

  // Helper function to format notification time
  const formatNotificationTime = (timestamp: string): string => {
    try {
      const date = new Date(timestamp);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMins = Math.floor(diffMs / 60000);

      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffMins < 1440) return `${Math.floor(diffMins / 60)}h ago`;
      return `${Math.floor(diffMins / 1440)}d ago`;
    } catch {
      return timestamp;
    }
  };

  // Show notification with custom options
  const showNotification = useCallback((
    content: string,
    type: SystemNotification['type'] = 'info',
    options?: {
      description?: string;
      action?: {
        label: string;
        onClick: () => void;
      };
      duration?: number;
    }
  ) => {
    const toastOptions: any = {
      duration: options?.duration || 4000,
      position: 'top-right' as const,
      description: options?.description,
    };

    if (options?.action) {
      toastOptions.action = options.action;
    }

    switch (type) {
      case 'success':
        toast.success(content, toastOptions);
        break;
      case 'error':
        toast.error(content, toastOptions);
        break;
      case 'warning':
        toast.warning(content, toastOptions);
        break;
      case 'info':
      default:
        toast.info(content, toastOptions);
        break;
    }

    // Show browser notification if enabled and permission granted
    if (enableBrowserNotifications && permission === 'granted') {
      new Notification('LiteMsg', {
        body: content,
        icon: '/favicon.ico',
      });
    }
  }, [permission, enableBrowserNotifications]);

  // Convenience methods for different notification types
  const showSuccessNotification = useCallback((content: string, description?: string) => {
    toast.success(content, {
      description,
      position: 'top-right' as const,
    });
  }, []);

  const showErrorNotification = useCallback((content: string, description?: string) => {
    toast.error(content, {
      description,
      position: 'top-right' as const,
      duration: 6000, // Show error notifications longer
    });
  }, []);

  const showWarningNotification = useCallback((content: string, description?: string) => {
    toast.warning(content, {
      description,
      position: 'top-right' as const,
    });
  }, []);

  const showInfoNotification = useCallback((content: string, description?: string) => {
    toast.info(content, {
      description,
      position: 'top-right' as const,
    });
  }, []);

  const showPromiseNotification = useCallback((
    promise: Promise<any>,
    options: {
      loading: string;
      success: (data: any) => string;
      error: string;
    }
  ) => {
    toast.promise(promise, {
      loading: options.loading,
      success: (data) => options.success(data),
      error: options.error,
      position: 'top-right' as const,
    });
  }, []);

  // Mark all notifications as read and show confirmation
  const handleMarkAllAsRead = useCallback(() => {
    markAllNotificationsRead();
    toast.info('All notifications marked as read', {
      position: 'top-right' as const,
      duration: 2000,
    });
  }, [markAllNotificationsRead]);

  const value: NotificationContextValue = {
    showNotification,
    showSuccessNotification,
    showErrorNotification,
    showWarningNotification,
    showInfoNotification,
    showPromiseNotification,
    unreadCount,
    markAllAsRead: handleMarkAllAsRead,
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export const useNotification = () => {
  const context = useContext(NotificationContext);
  if (context === undefined) {
    throw new Error('useNotification must be used within a SystemNotificationsProvider');
  }
  return context;
};

// Hook for displaying saved messages notifications specifically
export function useSavedMessagesNotifications() {
  const { showNotification, showSuccessNotification, showErrorNotification } = useNotification();

  return {
    showSavedMessage: (message: string, channelName?: string) => {
      showNotification(
        `Message saved from ${channelName || 'unknown channel'}`,
        'success',
        {
          description: message,
          duration: 5000,
        }
      );
    },

    showSaveError: (error: string) => {
      showErrorNotification('Failed to save message', error);
    },

    showSyncComplete: (count: number) => {
      showSuccessNotification(
        `Sync complete`,
        `${count} messages synchronized`
      );
    },

    showUnsavedMessage: (message: string) => {
      showNotification('Message unsaved', 'info', {
        description: message,
      });
    },

    showSavedMessageUpdate: (message: string) => {
      showInfoNotification('Saved message updated', message);
    },
  };
}

// Hook for displaying session-related notifications
export function useSessionNotifications() {
  const { showNotification, showSuccessNotification, showErrorNotification, showWarningNotification } = useNotification();

  return {
    showSessionCreated: (sessionId: string) => {
      showSuccessNotification('Session created successfully', `Session ID: ${sessionId.substring(0, 8)}...`);
    },

    showSessionExpired: () => {
      showWarningNotification('Session expired', 'Please create a new session to continue');
    },

    showSessionError: (error: string) => {
      showErrorNotification('Session error', error);
    },

    showNATSConnected: () => {
      showNotification('Connected to real-time updates', 'success');
    },

    showNATSDisconnected: () => {
      showNotification('Real-time updates disconnected', 'warning', {
        description: 'Some features may be unavailable',
      });
    },

    showMaxSessionsReached: (maxSessions: number) => {
      showWarningNotification(
        'Maximum sessions reached',
        `You have reached the maximum of ${maxSessions} concurrent sessions. Please close an existing session to continue.`
      );
    },
  };
}