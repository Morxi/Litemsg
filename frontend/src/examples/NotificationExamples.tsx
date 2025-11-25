"use client"

// Examples of using the new sonner-based notification system
// This file demonstrates various notification patterns and use cases

import {
  useNotification,
  useSavedMessagesNotifications,
  useSessionNotifications,
} from '@/components/SystemNotifications';
import { useEnhancedSavedMessages } from '@/components/dashboard/EnhancedSavedMessageManager';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useUserSession } from '@/hooks/useUserSession';
import React from 'react';

export function NotificationExamples() {
  const {
    showNotification,
    showSuccessNotification,
    showErrorNotification,
    showWarningNotification,
    showInfoNotification,
    showPromiseNotification,
    unreadCount,
    markAllAsRead,
  } = useNotification();

  const {
    showSavedMessage,
    showSaveError,
    showSyncComplete,
    showUnsavedMessage,
    showSavedMessageUpdate,
  } = useSavedMessagesNotifications();

  const {
    showSessionCreated,
    showSessionExpired,
    showSessionError,
    showNATSConnected,
    showNATSDisconnected,
    showMaxSessionsReached,
  } = useSessionNotifications();

  const { saveMessage, session, createSession, endSession } = useUserSession();
  const { savedMessages, syncWithSession } = useEnhancedSavedMessages();

  const [messageContent, setMessageContent] = React.useState('');
  const [channelName, setChannelName] = React.useState('');

  // Basic notification examples
  const showBasicNotifications = () => {
    showSuccessNotification('Operation completed successfully!');
    showInfoNotification('Here\'s some additional information', 'Click to learn more');
    showWarningNotification('Please review this setting', 'This action cannot be undone');
    showErrorNotification('Something went wrong', 'Please try again later');
  };

  // Custom notification with action
  const showNotificationWithAction = () => {
    showNotification('Message saved successfully', 'success', {
      description: 'Your message has been added to Saved Messages',
      action: {
        label: 'View',
        onClick: () => {
          // Navigate to saved messages
          console.log('Navigate to saved messages');
        },
      },
      duration: 6000,
    });
  };

  // Promise notification example
  const handleAsyncOperation = async () => {
    const promise = new Promise<{ id: string }>((resolve, reject) => {
      setTimeout(() => {
        if (Math.random() > 0.2) {
          resolve({ id: 'msg_' + Date.now() });
        } else {
          reject(new Error('Operation failed'));
        }
      }, 2000);
    });

    showPromiseNotification(promise, {
      loading: 'Saving message...',
      success: (data) => `Message saved with ID: ${data.id}`,
      error: 'Failed to save message',
    });
  };

  // Saved Messages notifications
  const handleSaveMessage = async () => {
    if (!messageContent.trim()) {
      showWarningNotification('Please enter a message', 'Message content cannot be empty');
      return;
    }

    try {
      // Simulate saving a message
      await new Promise(resolve => setTimeout(resolve, 1000));

      showSavedMessage(messageContent, channelName || 'general');
      setMessageContent('');
      setChannelName('');
    } catch (error) {
      showSaveError('Failed to save message');
    }
  };

  // Session management notifications
  const handleCreateSession = async () => {
    try {
      const newSession = await createSession();
      if (newSession) {
        showSessionCreated(newSession.id);
      }
    } catch (error) {
      showSessionError('Failed to create session');
    }
  };

  const handleEndSession = async () => {
    try {
      const success = await endSession();
      if (success) {
        showInfoNotification('Session ended successfully');
      }
    } catch (error) {
      showSessionError('Failed to end session');
    }
  };

  // Sync notifications
  const handleSyncMessages = async () => {
    try {
      await syncWithSession();
      // The sync notification is shown by the hook itself
    } catch (error) {
      showErrorNotification('Sync failed', 'Please check your connection');
    }
  };

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Notification System Examples</h1>
          <p className="text-muted-foreground">Demonstrates the sonner-based notification system</p>
        </div>
        <div className="text-right">
          <p className="text-sm text-muted-foreground">Unread notifications: {unreadCount}</p>
          <Button variant="outline" size="sm" onClick={markAllAsRead}>
            Mark all as read
          </Button>
        </div>
      </div>

      {/* Current Session Status */}
      <Card>
        <CardHeader>
          <CardTitle>Session Status</CardTitle>
          <CardDescription>Current user session and NATS connection status</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Session:</span>
            <span className="text-sm">
              {session ? `Active (${session.id.substring(0, 8)}...)` : 'Not active'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">NATS Channel:</span>
            <span className="text-sm font-mono">
              {session?.nats_channel || 'Not connected'}
            </span>
          </div>
          <div className="flex gap-2">
            <Button onClick={handleCreateSession} variant="outline">
              Create Session
            </Button>
            <Button onClick={handleEndSession} variant="outline" disabled={!session}>
              End Session
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Basic Notifications */}
      <Card>
        <CardHeader>
          <CardTitle>Basic Notifications</CardTitle>
          <CardDescription>Different types of basic notifications</CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={showBasicNotifications}>
            Show All Basic Types
          </Button>
        </CardContent>
      </Card>

      {/* Advanced Notifications */}
      <Card>
        <CardHeader>
          <CardTitle>Advanced Notifications</CardTitle>
          <CardDescription>Notifications with actions and promises</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button onClick={showNotificationWithAction} variant="outline">
            Show with Action
          </Button>
          <Button onClick={handleAsyncOperation} variant="outline">
            Async Operation
          </Button>
        </CardContent>
      </Card>

      {/* Saved Messages Notifications */}
      <Card>
        <CardHeader>
          <CardTitle>Saved Messages Notifications</CardTitle>
          <CardDescription>Demonstrates Saved Messages specific notifications</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Input
              placeholder="Channel name"
              value={channelName}
              onChange={(e) => setChannelName(e.target.value)}
            />
            <Textarea
              placeholder="Message content to save..."
              value={messageContent}
              onChange={(e) => setMessageContent(e.target.value)}
              rows={3}
            />
          </div>
          <Button onClick={handleSaveMessage} disabled={!messageContent.trim()}>
            Save Message
          </Button>
        </CardContent>
      </Card>

      {/* Session Notifications */}
      <Card>
        <CardHeader>
          <CardTitle>Session Management Notifications</CardTitle>
          <CardDescription>Demonstrates session-related notifications</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Button onClick={() => showNATSConnected()} variant="outline">
            NATS Connected
          </Button>
          <Button onClick={() => showNATSDisconnected()} variant="outline">
            NATS Disconnected
          </Button>
          <Button onClick={() => showMaxSessionsReached(5)} variant="outline">
            Max Sessions Reached
          </Button>
          <Button onClick={() => showSessionExpired()} variant="outline">
            Session Expired
          </Button>
        </CardContent>
      </Card>

      {/* Sync Operations */}
      <Card>
        <CardHeader>
          <CardTitle>Sync Operations</CardTitle>
          <CardDescription>Real-time sync notifications</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="text-sm">
              <p>Total saved messages: {savedMessages.length}</p>
              <p>Sync with session to get real-time updates</p>
            </div>
            <Button onClick={handleSyncMessages}>
              Sync Messages Now
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Custom Examples */}
      <Card>
        <CardHeader>
          <CardTitle>Custom Notification Examples</CardTitle>
          <CardDescription>Demonstrate specific use cases</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Button
              onClick={() => showSavedMessageUpdate('Message category updated to "Work"')}
              variant="outline"
              size="sm"
            >
              Saved Message Updated
            </Button>
            <Button
              onClick={() => showUnsavedMessage('This message has been removed from saved messages')}
              variant="outline"
              size="sm"
            >
              Message Unsaved
            </Button>
            <Button
              onClick={() => showSyncComplete(42)}
              variant="outline"
              size="sm"
            >
              Sync Complete
            </Button>
            <Button
              onClick={() => showSaveError('Network error occurred')}
              variant="outline"
              size="sm"
            >
              Save Error
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Usage Instructions */}
      <Card>
        <CardHeader>
          <CardTitle>Usage Instructions</CardTitle>
          <CardDescription>How to integrate notifications in your components</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="text-sm space-y-2">
            <p><strong>Basic usage:</strong></p>
            <pre className="bg-muted p-2 rounded text-xs">
              {`const { showNotification } = useNotification();

showNotification('Hello World', 'success');
showNotification('Error occurred', 'error', {
  description: 'Please try again',
  action: { label: 'Retry', onClick: retry }
});`}
            </pre>

            <p><strong>Saved Messages:</strong></p>
            <pre className="bg-muted p-2 rounded text-xs">
              {`const { showSavedMessage } = useSavedMessagesNotifications();

showSavedMessage(messageContent, channelName);`}
            </pre>

            <p><strong>Session Management:</strong></p>
            <pre className="bg-muted p-2 rounded text-xs">
              {`const { showSessionCreated } = useSessionNotifications();

showSessionCreated(sessionId);`}
            </pre>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}