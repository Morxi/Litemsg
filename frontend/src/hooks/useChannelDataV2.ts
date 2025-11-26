import { useEffect, useCallback, useRef } from "react";
import { useNatsClient, type ChannelEvent, type Message as NatsMessage } from "@/hooks/useNatsClient";
import { useUserMetadata } from "@/hooks/useUserMetadata";
import { logger } from "@/lib/logger";
import { getUserChannels, getPublicChannels, type UserChannel } from "@/lib/api";
import type { Channel } from "@/hooks/useNatsClient";
import { useChannelStore, useSessionStore } from "@/store/stores";

/**
 * V2 重构版 - 完全透明化的频道数据管理
 *
 * 设计原则：
 * 1. 数据流完全透明 - 所有依赖都通过参数显式传递
 * 2. 职责单一 - 只负责数据协调，不管理状态
 * 3. 业务驱动 - 围绕真实的用户场景设计
 * 4. 可测试性 - 所有数据都可从外部注入
 */

interface ChannelDataDependencies {
  // 认证信息
  isAuthenticated: boolean;
  publicKey: string | null;

  // 当前会话状态（从 Session Store 获取）
  currentChannel: string | null;
  autoSwitchOnNewMessage: boolean;

  // 业务回调（由上层组件提供）
  onChannelSelect: (channelId: string | null) => void;
  onUnreadUpdate: (channelId: string, count: number) => void;
  onLastReadUpdate: (channelId: string, timestamp: string) => void;

  // Store actions
  setPublicChannels: (channels: Channel[]) => void;
  setUserChannels: (channels: UserChannel[]) => void;
  setUserMetadata: (userId: string, metadata: any) => void;
  setLoadingState: (loading: boolean) => void;
  prefetchUserMetadata: (userIds: string[]) => Promise<void>;
}

interface ChannelDataReturn {
  // 状态信息
  isLoading: boolean;

  // 业务函数
  refreshChannelData: () => Promise<void>;
  preloadChannels: () => Promise<void>;

  // 事件处理器（供 NATS Client 使用）
  handleChannelEvent: (event: ChannelEvent) => void;
  handleNewMessage: (message: NatsMessage) => void;
}

/**
 * useChannelDataV2 - 频道数据协调器
 *
 * 业务场景：
 * 1. 用户登录时加载频道列表
 * 2. 实时处理频道事件（创建/删除/更新）
 * 3. 实时处理新消息并更新未读数
 * 4. 自动切换到有新消息的频道（如果开启）
 * 5. 预取用户信息提升性能
 */
export function useChannelDataV2({
  isAuthenticated,
  publicKey,
  currentChannel,
  autoSwitchOnNewMessage,
  onChannelSelect,
  onUnreadUpdate,
  onLastReadUpdate,
  setPublicChannels,
  setUserChannels,
  setUserMetadata,
  setLoadingState,
  prefetchUserMetadata,
}: ChannelDataDependencies): ChannelDataReturn {
  const { getUserMetadata } = useUserMetadata();
  const localChannels = useChannelStore(state => state.localChannels);

  // Refs 用于避免闭包陷阱和提供最新状态
  const dependenciesRef = useRef({
    currentChannel,
    autoSwitchOnNewMessage,
    localChannels,
    onChannelSelect,
    onUnreadUpdate,
  });

  // 更新 refs
  useEffect(() => {
    dependenciesRef.current = {
      currentChannel,
      autoSwitchOnNewMessage,
      localChannels,
      onChannelSelect,
      onUnreadUpdate,
    };
  }, [currentChannel, autoSwitchOnNewMessage, localChannels, onChannelSelect, onUnreadUpdate]);

  /**
   * 加载频道数据 - 主要业务逻辑
   */
  const refreshChannelData = useCallback(async () => {
    if (!isAuthenticated || !publicKey) {
      // 游客模式：只加载公开频道
      try {
        setLoadingState(true);
        logger.log('[ChannelDataV2] Loading public channels for guest user');

        const publicChannels = await getPublicChannels();
        setPublicChannels(publicChannels);

        logger.log(`[ChannelDataV2] Loaded ${publicChannels.length} public channels`);
      } catch (error) {
        logger.error('[ChannelDataV2] Failed to load public channels:', error);
      } finally {
        setLoadingState(false);
      }
      return;
    }

    // 认证用户：加载用户频道 + 公开频道
    try {
      setLoadingState(true);
      logger.log('[ChannelDataV2] Loading channel data for authenticated user');

      // 1. 加载用户频道
      const userResponse = await getUserChannels(publicKey);
      const userChannelsData = userResponse.channels;

      // 过滤活跃频道（用户已加入或私聊）
      const activeUserChannels = userChannelsData.filter(uc => {
        return uc.role !== '' && uc.member_id !== '' ||
               uc.type === 'conversation' ||
               uc.type === 'private_message';
      });

      logger.log(`[ChannelDataV2] Loaded ${activeUserChannels.length} user channels`);

      // 2. 加载公开频道
      const publicChannels = await getPublicChannels();
      logger.log(`[ChannelDataV2] Loaded ${publicChannels.length} public channels`);

      // 3. 更新 Store（Channel Store 会自动合并去重）
      setUserChannels(activeUserChannels);
      setPublicChannels(publicChannels);

      // 4. 预取用户元数据
      const uniqueUserIds = new Set<string>();
      activeUserChannels.forEach(uc => {
        if (uc.last_message_sender) uniqueUserIds.add(uc.last_message_sender);
      });

      if (uniqueUserIds.size > 0) {
        await prefetchUserMetadata(Array.from(uniqueUserIds));
      }

    } catch (error) {
      logger.error('[ChannelDataV2] Failed to load channel data:', error);
    } finally {
      setLoadingState(false);
    }
  }, [
    isAuthenticated,
    publicKey,
    setPublicChannels,
    setUserChannels,
    setLoadingState,
    prefetchUserMetadata
  ]);

  /**
   * 预加载频道数据 - 优化首次加载体验
   */
  const preloadChannels = useCallback(async () => {
    if (!isAuthenticated) return;

    try {
      logger.log('[ChannelDataV2] Preloading user metadata...');
      const localChannels = useChannelStore.getState().localChannels;

      const userIds = new Set<string>();
      localChannels.forEach(channel => {
        // 预取活跃用户和最近发消息的用户
        if (channel.last_message_sender) userIds.add(channel.last_message_sender);
      });

      if (userIds.size > 0) {
        await prefetchUserMetadata(Array.from(userIds));
        logger.log(`[ChannelDataV2] Preloaded metadata for ${userIds.size} users`);
      }
    } catch (error) {
      logger.warn('[ChannelDataV2] Failed to preload user metadata:', error);
    }
  }, [isAuthenticated, prefetchUserMetadata]);

  /**
   * 处理频道事件 - 实时频道管理
   */
  const handleChannelEvent = useCallback((event: ChannelEvent) => {
    logger.log('[ChannelDataV2] Handling channel event:', event);

    const { localChannels } = dependenciesRef.current;

    switch (event.type) {
      case 'channel_created':
      case 'channel_updated':
        const existingIndex = localChannels.findIndex(c => c.id === event.channel.id);

        if (existingIndex >= 0) {
          // 更新现有频道
          useChannelStore.getState().updateChannel(event.channel.id, event.channel);
        } else {
          // 添加新频道
          useChannelStore.getState().addChannel(event.channel);
        }

        logger.log(`[ChannelDataV2] ${event.type === 'channel_created' ? 'Added' : 'Updated'} channel: ${event.channel.name}`);
        break;

      case 'channel_deleted':
        useChannelStore.getState().removeChannel(event.channelId);
        logger.log(`[ChannelDataV2] Deleted channel: ${event.channelId}`);

        // 如果删除的是当前频道，清空选择
        if (dependenciesRef.current.currentChannel === event.channelId) {
          dependenciesRef.current.onChannelSelect(null);
        }
        break;

      case 'member_joined':
      case 'member_left':
        // 更新频道成员信息
        const channel = localChannels.find(c => c.id === event.channelId);
        if (channel) {
          const updatedChannel = {
            ...channel,
            member_count: event.memberCount
          };
          useChannelStore.getState().updateChannel(event.channelId, updatedChannel);
        }
        break;
    }
  }, []);

  /**
   * 处理新消息 - 实时消息处理和未读管理
   */
  const handleNewMessage = useCallback((message: NatsMessage) => {
    const { currentChannel, autoSwitchOnNewMessage, onUnreadUpdate } = dependenciesRef.current;

    logger.log(`[ChannelDataV2] New message in channel ${message.channel_id}`);

    // 1. 更新未读计数
    if (message.channel_id !== currentChannel) {
      onUnreadUpdate(message.channel_id, 1);
    }

    // 2. 自动切换频道（如果开启且符合条件）
    if (autoSwitchOnNewMessage && !currentChannel) {
      onChannelSelect(message.channel_id);
    }

    // 3. 预取发送者信息
    if (message.sender_pubkey) {
      const senderId = message.sender_pubkey;
      const existingMetadata = useChannelStore.getState().userMetadata.get(senderId);

      if (!existingMetadata) {
        getUserMetadata(senderId).then(metadata => {
          if (metadata) {
            useChannelStore.getState().setUserMetadata(senderId, metadata);
          }
        });
      }
    }

    // 4. 更新频道最后消息信息（可选）
    const channel = useChannelStore.getState().localChannels.find(c => c.id === message.channel_id);
    if (channel) {
      const updatedChannel = {
        ...channel,
        last_message: message.content,
        last_message_sender: message.sender_pubkey,
        last_message_timestamp: message.timestamp,
      };
      useChannelStore.getState().updateChannel(message.channel_id, updatedChannel);
    }
  }, []);

  // 初始化加载
  useEffect(() => {
    refreshChannelData();
  }, [refreshChannelData]);

  return {
    isLoading: useChannelStore(state => state.isLoadingUserChannels),
    refreshChannelData,
    preloadChannels,
    handleChannelEvent,
    handleNewMessage,
  };
}