import { useUserMetadata } from "@/hooks/useUserMetadata";
import { getConversations, getPublicChannels, getUserChannels, type Conversation, type PublicChannel, type UserChannel } from "@/lib/api";
import { logger } from "@/lib/logger";
import { type Channel, type ChannelEvent, type Message as NatsMessage } from "@/lib/natsClient";
import { useChannelStore } from "@/store/stores";
import { useCallback, useEffect, useRef } from "react";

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

  // Store actions
  setPublicChannels: (channels: PublicChannel[]) => void;
  setUserChannels: (channels: UserChannel[]) => void;
  setEnableUserSorting: (enabled: boolean) => void;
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
  setPublicChannels,
  setUserChannels,
  setEnableUserSorting,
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

        // 更新 Store（传递的函数）
        setPublicChannels(publicChannels);


        // 更新 Channel Store 的本地频道数据
        const channelStore = useChannelStore.getState();
        channelStore.setUserChannels([]); // 清空用户频道
        channelStore.setPublicChannels(publicChannels);



        // 触发频道合并，这会更新 localChannels
        channelStore.mergeChannels();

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
      logger.log('[ChannelDataV2] User channels response:', userResponse);
      const userChannelsData = userResponse?.channels || [];
      logger.log('[ChannelDataV2] User channels data:', userChannelsData);

      // 1.1 追加会话列表（私聊/群聊）到用户频道（后端可能未在用户频道接口返回会话时的兜底）
      try {
        const convResp = await getConversations();
        const convs: Conversation[] = convResp.conversations || [];
        if (convs.length > 0) {
          const mapped: UserChannel[] = convs.map((c) => ({
            id: c.id,
            name: c.target_user?.nickname || c.name || '',
            description: c.description || '',
            type: c.type,
            is_private: true,
            persist_messages: true,
            allow_guest_messages: false,
            allow_guest_uploads: false,
            max_members: c.max_members || 2,
            sort_order: 0,
            role: c.user_role || 'member',
            member_id: '',
            message_count: 0,
            created: c.created,
            updated: c.updated,
            ...(c.target_user ? { target_user: c.target_user } : {}),
          } as unknown as UserChannel));
          const existingIds = new Set(userChannelsData.map(u => u.id));
          const merged = [...userChannelsData, ...mapped.filter(m => !existingIds.has(m.id))];
          // Replace userChannelsData reference for subsequent steps
          (userChannelsData as UserChannel[]).splice(0, userChannelsData.length, ...merged);
          logger.log(`[ChannelDataV2] Appended ${mapped.length} conversations to user channels`);
        }
      } catch (e) {
        logger.warn('[ChannelDataV2] getConversations failed or unavailable, skipping:', e);
      }

      // 过滤活跃频道（用户已加入或私聊）
      const activeUserChannels = userChannelsData.filter(uc => {
        // 检查用户是否已加入频道（有角色和成员ID）
        const hasMembership = uc.role && uc.role !== '' && uc.member_id && uc.member_id !== '';
        // 检查是否为对话类型
        const isConversation = uc.type === 'conversation' || uc.type === 'private_message';
        return hasMembership || isConversation;
      });

      logger.log(`[ChannelDataV2] Loaded ${activeUserChannels.length} user channels`);

      // 2. 加载公开频道
      const publicChannels = await getPublicChannels();
      logger.log(`[ChannelDataV2] Loaded ${publicChannels.length} public channels`);

      // 3. 更新 Store
      setUserChannels(activeUserChannels);
      setEnableUserSorting(true);
      setPublicChannels(publicChannels);
      useChannelStore.getState().setUserSortingEnabled(true);

      // 4. 更新 Channel Store 的本地频道数据（这是缺失的关键步骤）
      const channelStore = useChannelStore.getState();

      // 由于没有 setLocalChannels 函数，我们需要通过合并的方式来更新
      // 设置频道数据到 Channel Store，这会触发 localChannels 的更新
      channelStore.setUserChannels(activeUserChannels);
      channelStore.setPublicChannels(publicChannels);

      // 触发频道合并，这会更新 localChannels
      channelStore.mergeChannels();

      // 4. 预取用户元数据 - 注释掉因为 UserChannel 类型没有 last_message_sender 字段
      // const uniqueUserIds = new Set<string>();
      // activeUserChannels.forEach(uc => {
      //   if (uc.last_message_sender) uniqueUserIds.add(uc.last_message_sender);
      // });

      // if (uniqueUserIds.size > 0) {
      //   await prefetchUserMetadata(Array.from(uniqueUserIds));
      // }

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
      // Channel type doesn't have last_message_sender field
      // const userIds = new Set<string>();
      // const localChannels = useChannelStore.getState().localChannels;
      // localChannels.forEach(channel => {
      //   if (channel.last_message_sender) userIds.add(channel.last_message_sender);
      // });

      // if (userIds.size > 0) {
      //   await prefetchUserMetadata(Array.from(userIds));
      //   logger.log(`[ChannelDataV2] Preloaded metadata for ${userIds.size} users`);
      // }
    } catch (error) {
      logger.warn('[ChannelDataV2] Failed to preload user metadata:', error);
    }
  }, [isAuthenticated]);

  /**
   * 处理频道事件 - 实时频道管理
   */
  const handleChannelEvent = useCallback((event: ChannelEvent) => {
    logger.log('[ChannelDataV2] Handling channel event:', event);

    const { localChannels } = dependenciesRef.current;

    switch (event.type) {
      case 'created':
      case 'updated':
        if (!event.channel) return;

        const existingIndex = localChannels.findIndex(c => c.id === event.channel!.id);

        if (existingIndex >= 0) {
          // 更新现有频道
          const channelUpdate: Partial<Channel> = {
            id: event.channel!.id,
            name: event.channel!.name,
            description: event.channel!.description,
            type: event.channel!.type as Channel['type'],
            is_private: event.channel!.is_private ?? false,
            persist_messages: event.channel!.persist_messages ?? false,
            allow_guest_messages: event.channel!.allow_guest_messages ?? false,
            allow_guest_uploads: event.channel!.allow_guest_uploads ?? false,
            max_members: event.channel!.max_members ?? 0,
            createdAt: event.channel!.createdAt,
            created: event.channel!.createdAt,
            updated: event.channel!.createdAt,
          };
          useChannelStore.getState().updateChannel(event.channel!.id, channelUpdate);
        } else {
          // 添加新频道 - Convert PublicChannel to Channel
          const newChannel: Channel = {
            id: event.channel!.id,
            name: event.channel!.name,
            description: event.channel!.description,
            createdAt: event.channel!.createdAt,
            created: event.channel!.createdAt,
            updated: event.channel!.createdAt,
            persist_messages: event.channel!.persist_messages || false,
            allow_guest_messages: event.channel!.allow_guest_messages || false,
            allow_guest_uploads: event.channel!.allow_guest_uploads || false,
            is_private: event.channel!.is_private || false,
            type: (event.channel!.type as Channel['type']) || 'public',
            max_members: event.channel!.max_members || 0,
            sort_order: 0,
            message_count: 0,
          };
          useChannelStore.getState().addChannel(newChannel);
        }

        logger.log(`[ChannelDataV2] ${event.type === 'created' ? 'Added' : 'Updated'} channel: ${event.channel!.name}`);
        break;

      case 'deleted':
        useChannelStore.getState().removeChannel(event.channel_id);
        logger.log(`[ChannelDataV2] Deleted channel: ${event.channel_id}`);

        // 如果删除的是当前频道，清空选择
        if (dependenciesRef.current.currentChannel === event.channel_id) {
          dependenciesRef.current.onChannelSelect(null);
        }
        break;

      case 'member_added':
      case 'member_removed':
        // ChannelEvent doesn't have memberCount field, so we can't update member count
        // This would need to be added to the event type if needed
        logger.log(`[ChannelDataV2] Member ${event.type} in channel: ${event.channel_id}`);
        break;
    }
  }, []);

  /**
   * 处理新消息 - 实时消息处理和未读管理
   */
  const handleNewMessage = useCallback((message: NatsMessage) => {
    const { currentChannel, autoSwitchOnNewMessage, onUnreadUpdate, onChannelSelect } = dependenciesRef.current;

    logger.log(`[ChannelDataV2] New message in channel ${message.channel}`);

    // 1. 更新未读计数
    if (message.channel !== currentChannel) {
      onUnreadUpdate(message.channel, 1);
    }

    // 2. 自动切换频道（如果开启且符合条件）
    if (autoSwitchOnNewMessage && !currentChannel) {
      onChannelSelect(message.channel);
    }

    // 3. 预取发送者信息
    if (message.pubkey) {
      const senderId = message.pubkey;
      const existingMetadata = useChannelStore.getState().userMetadata.get(senderId);

      if (!existingMetadata) {
        getUserMetadata(senderId).then(metadata => {
          if (metadata) {
            useChannelStore.getState().setUserMetadata(senderId, metadata);
          }
        });
      }
    }

    // 4. Channel type doesn't have last_message fields, so skip updating channel info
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
