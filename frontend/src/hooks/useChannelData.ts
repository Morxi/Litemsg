import { useEffect, useCallback, useRef } from "react";
import { useNatsClient, type ChannelEvent, type Message as NatsMessage } from "@/hooks/useNatsClient";
import { useUserMetadata } from "@/hooks/useUserMetadata";
import { logger } from "@/lib/logger";
import { getUserChannels, getPublicChannels, type UserChannel } from "@/lib/api";
import type { Channel } from "@/hooks/useNatsClient";

interface UseChannelDataProps {
  isAuthenticated: boolean;
  publicKey: string | null;
  selectedChannel: string | null;
  autoSwitchOnNewMessage: boolean;
  setSelectedChannel: (channelId: string | null) => void;
  setUnreadCounts: (updater: (prev: Map<string, number>) => Map<string, number>) => void;
  setLastReadTimestamp: (updater: (prev: Map<string, string>) => Map<string, string>) => void;
  setUserMetadataMap: (updater: (prev: Map<string, any>) => Map<string, any>) => void;
  setLocalChannels: (channels: Channel[]) => void;
  setUserChannels: (channels: UserChannel[]) => void;
  setEnableUserSorting: (enabled: boolean) => void;
  setIsLoadingUserChannels: (loading: boolean) => void;
  // 新增：显式传递 localChannels，避免隐式依赖
  localChannels: Channel[];
}

/**
 * useChannelData - 频道数据层
 * 封装 refreshAllChannelData、NATS handleChannelEvent、handleNewMessage 以及 unread 相关副作用
 * 集中处理与频道/消息有关的 useEffect
 */
export function useChannelData({
  isAuthenticated,
  publicKey,
  selectedChannel,
  autoSwitchOnNewMessage,
  setSelectedChannel,
  setUnreadCounts,
  setLastReadTimestamp,
  setUserMetadataMap,
  setLocalChannels,
  setUserChannels,
  setEnableUserSorting,
  setIsLoadingUserChannels,
  localChannels // 显式传递，避免隐式依赖
}: UseChannelDataProps) {
  const { getUserMetadata, prefetchUsers } = useUserMetadata();
  const setChannelListRef = useRef<((channels: Channel[]) => void) | null>(null);

  // 使用 ref 存储最新的状态值，避免回调闭包陷阱
  const selectedChannelRef = useRef(selectedChannel);
  const localChannelsRef = useRef(localChannels); // 现在使用传入的 localChannels
  const autoSwitchRef = useRef(autoSwitchOnNewMessage);
  const publicKeyRef = useRef(publicKey);

  // 更新 ref 当状态变化时
  useEffect(() => {
    selectedChannelRef.current = selectedChannel;
  }, [selectedChannel]);

  useEffect(() => {
    localChannelsRef.current = localChannels;
  }, [localChannels]);

  useEffect(() => {
    autoSwitchRef.current = autoSwitchOnNewMessage;
  }, [autoSwitchOnNewMessage]);

  useEffect(() => {
    publicKeyRef.current = publicKey;
  }, [publicKey]);

  // Load channels - different logic for authenticated vs guest users
  const refreshAllChannelData = useCallback(async () => {
    try {
      setIsLoadingUserChannels(true);
      logger.log('[useChannelData] Starting channel data refresh...');

      if (isAuthenticated && publicKey) {
        // Authenticated user: get complete user channel information
        const response = await getUserChannels(publicKey);
        const userChannelsData = response.channels;
        logger.log(`[useChannelData] Fetched ${userChannelsData.length} user channels`);

        // Filter out channels that the user has left (no role and member_id)
        const activeUserChannels = userChannelsData.filter(uc => {
          // Keep channels that have a role (member, admin, owner)
          // or are private conversations (type === 'conversation' or 'private_message')
          return uc.role !== '' && uc.member_id !== '' ||
                 uc.type === 'conversation' ||
                 uc.type === 'private_message';
        });

        logger.log(`[useChannelData] Filtered to ${activeUserChannels.length} active channels from ${userChannelsData.length} total`);

        // Convert UserChannel to Channel format for NATS client
        const channelsForNats: Channel[] = activeUserChannels.map(uc => {
          const normalizedType = ((uc.type as Channel['type']) || 'public') as Channel['type'];
          const inferredConversationType: Channel['conversation_type'] | undefined =
            normalizedType === 'conversation'
              ? (uc.target_user ? 'private_message' : 'group')
              : normalizedType === 'private_message'
                ? 'private_message'
                : normalizedType === 'group'
                  ? 'group'
                  : undefined;

          // Ensure proper string decoding for channel name and description
          const decodeString = (str: string): string => {
            if (!str) return '';
            try {
              // Fix potential double-encoded strings
              let decoded = str;
              // If string appears to be URL-encoded, decode it
              if (str.includes('%') || str.includes('\\u')) {
                // Handle URL-encoded components
                decoded = decodeURIComponent(str);
                // Handle Unicode escape sequences
                decoded = decoded.replace(/\\u([0-9a-fA-F]{4})/g, (_match, hex) => {
                  return String.fromCharCode(parseInt(hex, 16));
                });
              }
              return decoded;
            } catch (error) {
              console.warn('Failed to decode string:', str, error);
              return str;
            }
          };

          const result: Channel = {
            id: uc.id,
            name: decodeString(uc.name),
            description: decodeString(uc.description),
            createdAt: uc.created || '',
            created: uc.created || '',
            updated: uc.updated || '',
            max_members: uc.max_members || 1000,
            is_private: uc.is_private || false,
            type: normalizedType,
            persist_messages: uc.persist_messages,
            allow_guest_messages: uc.allow_guest_messages,
            allow_guest_uploads: uc.allow_guest_uploads,
            message_count: uc.message_count,
            role: (uc.role as 'owner' | 'admin' | 'member') || 'member',
            sort_order: uc.sort_order,
            target_user: uc.target_user ? {
              id: uc.target_user.id,
              nickname: decodeString(uc.target_user.nickname),
              avatar: uc.target_user.avatar
            } : undefined
          };

          // Add conversation_type only if it's defined
          if (inferredConversationType !== undefined) {
            result.conversation_type = inferredConversationType;
          }

          return result;
        });

        logger.log('[useChannelData] Loaded user channels', {
          count: channelsForNats.length,
          channelIds: channelsForNats.map(c => ({ id: c.id, name: c.name, type: c.type }))
        });

        // Update both local state and NATS client state
        setLocalChannels(channelsForNats);
        setChannelListRef.current?.(channelsForNats);
        setUserChannels(activeUserChannels); // Use filtered data
        setEnableUserSorting(true);

        logger.log('[useChannelData] Updated channel states', {
          localChannelsCount: channelsForNats.length,
          userChannelsCount: activeUserChannels.length
        });
      } else {
        // Guest user: only get public channels
        const publicChannelsData = await getPublicChannels();

        // Ensure proper string decoding for public channels
        const decodeString = (str: string): string => {
          if (!str) return '';
          try {
            // Fix potential double-encoded strings
            let decoded = str;
            // If string appears to be URL-encoded, decode it
            if (str.includes('%') || str.includes('\\u')) {
              // Handle URL-encoded components
              decoded = decodeURIComponent(str);
              // Handle Unicode escape sequences
              decoded = decoded.replace(/\\u([0-9a-fA-F]{4})/g, (_match, hex) => {
                return String.fromCharCode(parseInt(hex, 16));
              });
            }
            return decoded;
          } catch (error) {
            console.warn('Failed to decode public channel string:', str, error);
            return str;
          }
        };

        // Convert PublicChannel to Channel format
        const channelsForNats: Channel[] = publicChannelsData.map(channel => ({
          id: channel.id,
          name: decodeString(channel.name),
          description: decodeString(channel.description),
          sort_order: 0,
          type: 'public' as const,
          is_private: false,
          created: channel.created,
          updated: channel.updated,
          createdAt: channel.created,
          persist_messages: channel.persist_messages,
          allow_guest_messages: channel.allow_guest_messages,
          allow_guest_uploads: channel.allow_guest_uploads,
          message_count: channel.message_count,
          max_members: 1000, // Default value
        }));

        // Update both local state and NATS client state
        setLocalChannels(channelsForNats);
        setChannelListRef.current?.(channelsForNats);
        setUserChannels([]); // Empty for guests
        setEnableUserSorting(false); // No sorting for guests
      }

    } catch (error) {
      logger.error('Failed to refresh channel data:', error);
      setLocalChannels([]);
      setChannelListRef.current?.([]);
      setUserChannels([]);
      setEnableUserSorting(false);
    } finally {
      setIsLoadingUserChannels(false);
    }
  }, [isAuthenticated, publicKey, setEnableUserSorting, setIsLoadingUserChannels, setLocalChannels, setUserChannels]);

  // Handle channel events from NATS
  const handleChannelEvent = useCallback((event: ChannelEvent) => {
    logger.log('[useChannelData] Channel event received:', event);

    // When a new channel is created, refresh the channel list
    if (event.type === 'created') {
      logger.log('[useChannelData] New channel created, refreshing list...');
      refreshAllChannelData();
    }
  }, [refreshAllChannelData]);

  // Handle new messages and auto-switch to channel - 使用 ref 获取最新状态
  const handleNewMessage = useCallback((channelId: string, message: NatsMessage) => {
    // 使用 ref 获取最新状态，避免闭包陷阱
    const currentSelectedChannel = selectedChannelRef.current;
    const currentLocalChannels = localChannelsRef.current;
    const currentAutoSwitch = autoSwitchRef.current;
    const currentPublicKey = publicKeyRef.current;

    logger.log(`[useChannelData] New message in channel ${channelId} from ${message.nickname}:`, message.content);
    logger.log(`[useChannelData] Current state - selected: ${currentSelectedChannel}, auto-switch: ${currentAutoSwitch}, pubkey: ${currentPublicKey}`);

    // Don't process messages from current user for unread counts
    if (message.pubkey !== currentPublicKey) {
      // Only increment unread count if not currently viewing this channel
      // OR if viewing the channel but page doesn't have focus
      if (currentSelectedChannel !== channelId || !document.hasFocus()) {
        setUnreadCounts(prev => {
          const newCounts = new Map(prev);
          const currentCount = newCounts.get(channelId) || 0;
          newCounts.set(channelId, currentCount + 1);
          return newCounts;
        });
      }
    }

    // Check if auto-switch is enabled
    if (!currentAutoSwitch) {
      logger.log(`[useChannelData] Auto-switch is disabled, skipping auto-switch logic`);
      return;
    }

    // Don't switch if the message is from the current user
    if (message.pubkey === currentPublicKey) {
      return;
    }

    // Auto-switch logic using ref values
    const selectedIsSaved = currentSelectedChannel ?
      (currentLocalChannels.find((ch) => ch.id === currentSelectedChannel)?.type === 'owner') : false;

    const shouldAutoSwitch = !currentSelectedChannel || selectedIsSaved ||
      (currentSelectedChannel === channelId && !document.hasFocus());

    // Higher priority for private_message messages
    const isDMChannel = currentLocalChannels.find((ch) =>
      ch.id === channelId && ch.type === 'private_message'
    );
    const isHighPriority = isDMChannel;

    logger.log(`[useChannelData] Auto-switch conditions - should: ${shouldAutoSwitch}, priority: ${isHighPriority}, selected: ${currentSelectedChannel}, channelId: ${channelId}`);

    if (shouldAutoSwitch && isHighPriority) {
      logger.log(`[useChannelData] Auto-switching to channel ${channelId} (conditions met)`);
      setSelectedChannel(channelId);

      // Update unread counts - clear unread for this channel since we're switching to it
      setUnreadCounts(prev => {
        const newCounts = new Map(prev);
        newCounts.delete(channelId);
        return newCounts;
      });
    } else {
      logger.log(`[useChannelData] Not auto-switching. shouldAutoSwitch=${shouldAutoSwitch}, isHighPriority=${isHighPriority}`);
    }
  }, [setSelectedChannel, setUnreadCounts]); // 只依赖函数，不依赖状态

  // Initialize NATS client with event handlers
  const { connected, channels: natsChannels, messages, subscribeToChannel, publishMessage, setChannelList } = useNatsClient({
    onChannelEvent: handleChannelEvent,
    onNewMessage: handleNewMessage,
    onChannelRefreshNeeded: refreshAllChannelData,
    onChannelShouldSubscribe: (channelId: string) => {
      // Auto-subscribe to new channels when they're added
      subscribeToChannel(channelId).catch(err => {
        logger.error(`[useChannelData] Failed to auto-subscribe to channel ${channelId}:`, err);
      });
    }
  });

  useEffect(() => {
    setChannelListRef.current = setChannelList;
  }, [setChannelList]);

  // Load channels when auth state changes
  useEffect(() => {
    refreshAllChannelData();
  }, [refreshAllChannelData]);

  // Subscribe to selected channel and mark as read
  useEffect(() => {
    if (selectedChannel && connected) {
      // Skip subscription for special system channels
      if (selectedChannel !== 'saved-messages') {
        subscribeToChannel(selectedChannel);
      }

      // Mark channel as read when selected
      setUnreadCounts(prev => {
        const next = new Map(prev);
        next.set(selectedChannel, 0);
        return next;
      });
      // Store the current timestamp as last read
      setLastReadTimestamp(prev => {
        const next = new Map(prev);
        next.set(selectedChannel, new Date().toISOString());
        return next;
      });
    }
  }, [selectedChannel, connected, subscribeToChannel, setLastReadTimestamp, setUnreadCounts]);

  // Additional effect to handle clearing unread counts when already in a channel
  useEffect(() => {
    if (selectedChannel) {
      // Clear unread count for the selected channel immediately
      setUnreadCounts(prev => {
        const next = new Map(prev);
        next.set(selectedChannel, 0);
        return next;
      });

      // Update last read timestamp even if not connected yet
      setLastReadTimestamp(prev => {
        const next = new Map(prev);
        next.set(selectedChannel, new Date().toISOString());
        return next;
      });
    }
  }, [selectedChannel, setLastReadTimestamp, setUnreadCounts]);

  // Handle page focus/blur to clear unread counts for current channel
  useEffect(() => {
    const handleFocus = () => {
      // When page gains focus, clear unread count for current channel
      if (selectedChannel) {
        setUnreadCounts(prev => {
          const next = new Map(prev);
          next.set(selectedChannel, 0);
          return next;
        });

        // Update last read timestamp to current time
        setLastReadTimestamp(prev => {
          const next = new Map(prev);
          next.set(selectedChannel, new Date().toISOString());
          return next;
        });
      }
    };

    // Add focus event listener
    window.addEventListener('focus', handleFocus);

    // Cleanup
    return () => {
      window.removeEventListener('focus', handleFocus);
    };
  }, [selectedChannel, setLastReadTimestamp, setUnreadCounts]);

  // Prefetch user metadata for messages with pubkeys
  useEffect(() => {
    if (!selectedChannel) return;
    const currentMessages = messages.get(selectedChannel);
    if (!currentMessages) return;

    // Extract unique pubkeys from messages
    const pubkeys = Array.from(
      new Set(
        currentMessages
          .map((msg) => msg.pubkey)
          .filter((pubkey): pubkey is string => !!pubkey)
      )
    );

    // Prefetch user metadata
    if (pubkeys.length > 0) {
      prefetchUsers(pubkeys);

      // Fetch and cache metadata
      pubkeys.forEach(async (pubkey) => {
        const metadata = await getUserMetadata(pubkey);
        if (metadata) {
          setUserMetadataMap(prev => new Map(prev).set(pubkey, {
            is_admin: metadata.is_admin,
            avatar: metadata.avatar ?? null,
            id: metadata.id,
          }));
        } else {
          // User not found or deleted, provide fallback metadata
          setUserMetadataMap(prev => new Map(prev).set(pubkey, {
            is_admin: false,
            avatar: null,
            id: '',
          }));
        }
      });
    }
  }, [messages, selectedChannel, getUserMetadata, prefetchUsers, setUserMetadataMap]);

  return {
    // NATS state
    connected,
    channels: natsChannels,
    messages,
    subscribeToChannel,
    publishMessage,

    // Channel management
    refreshAllChannelData,
    setChannelListRef
  };
}
