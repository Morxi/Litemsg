import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { Channel } from "@/hooks/useNatsClient";
import type { UserChannel } from "@/lib/api";

// 频道域 - 负责频道管理和元数据
interface ChannelState {
  // 频道列表
  publicChannels: Channel[];
  userChannels: UserChannel[];
  localChannels: Channel[]; // 合并后的频道列表

  // 用户元数据缓存
  userMetadata: Map<string, any>;

  // 加载状态
  isLoadingUserChannels: boolean;
  userSortingEnabled: boolean;

  // 频道创建/编辑表单状态
  channelForm: {
    createMode: boolean;
    editMode: boolean;
    editingId: string | null;

    // 创建表单
    name: string;
    description: string;
    persistMessages: boolean;
    maxAge: number;
    maxMsgs: number;

    // 编辑表单
    editDescription: string;
    editPersistMessages: boolean;
  };

  // 频道操作状态
  operations: {
    deletingChannel: Channel | null;
    leavingChannel: Channel | null;
    managingMembers: Channel | null;
  };
}

interface ChannelActions {
  // Channel management
  setPublicChannels: (channels: Channel[]) => void;
  setUserChannels: (channels: UserChannel[]) => void;
  addChannel: (channel: Channel) => void;
  updateChannel: (channelId: string, updates: Partial<Channel>) => void;
  removeChannel: (channelId: string) => void;

  // User metadata
  setUserMetadata: (userId: string, metadata: any) => void;
  batchSetUserMetadata: (metadata: Map<string, any>) => void;
  prefetchUserMetadata: (userIds: string[]) => Promise<void>;

  // Loading state
  setLoadingState: (loading: boolean) => void;
  toggleUserSorting: () => void;

  // Form management
  startCreateChannel: () => void;
  startEditChannel: (channel: Channel) => void;
  closeChannelForms: () => void;
  updateFormFields: (fields: Partial<ChannelState['channelForm']>) => void;
  resetForm: () => void;

  // Operations
  setDeletingChannel: (channel: Channel | null) => void;
  setLeavingChannel: (channel: Channel | null) => void;
  setManagingMembers: (channel: Channel | null) => void;
}

export const useChannelStore = create<ChannelState & ChannelActions>()(
  subscribeWithSelector((set, get) => ({
    // Initial state
    publicChannels: [],
    userChannels: [],
    localChannels: [],
    userMetadata: new Map(),
    isLoadingUserChannels: false,
    userSortingEnabled: false,

    channelForm: {
      createMode: false,
      editMode: false,
      editingId: null,
      name: '',
      description: '',
      persistMessages: false,
      maxAge: 24 * 60 * 60, // 24 hours
      maxMsgs: 1000,
      editDescription: '',
      editPersistMessages: false,
    },

    operations: {
      deletingChannel: null,
      leavingChannel: null,
      managingMembers: null,
    },

    // Channel management
    setPublicChannels: (channels) => {
      set({ publicChannels: channels });
      get().mergeChannels();
    },

    setUserChannels: (channels) => {
      set({ userChannels: channels });
      get().mergeChannels();
    },

    mergeChannels: () => {
      const { publicChannels, userChannels } = get();
      // 合并逻辑：用户频道 + 公共频道，去重
      const userChannelIds = new Set(userChannels.map(uc => uc.channel_id));
      const filteredPublicChannels = publicChannels.filter(
        pc => !userChannelIds.has(pc.id)
      );

      const mergedChannels = [
        ...userChannels.map(uc => ({
          id: uc.channel_id,
          name: uc.channel_name,
          description: uc.channel_description || '',
          type: uc.type || 'public',
          is_private: uc.is_private || false,
          persist_messages: uc.persist_messages,
          allow_guest_uploads: uc.allow_guest_uploads,
          member_count: uc.member_count,
          last_message: uc.last_message,
          last_message_sender: uc.last_message_sender,
          last_message_timestamp: uc.last_message_timestamp,
          created_at: uc.created_at,
          updated_at: uc.updated_at,
          // 添加必要的字段
          conversation_type: uc.conversation_type,
          user_id: uc.user_id,
        })),
        ...filteredPublicChannels
      ] as Channel[];

      set({ localChannels: mergedChannels });
    },

    addChannel: (channel) => set((state) => ({
      localChannels: [...state.localChannels, channel]
    })),

    updateChannel: (channelId, updates) => set((state) => ({
      localChannels: state.localChannels.map(channel =>
        channel.id === channelId ? { ...channel, ...updates } : channel
      )
    })),

    removeChannel: (channelId) => set((state) => ({
      localChannels: state.localChannels.filter(channel => channel.id !== channelId)
    })),

    // User metadata
    setUserMetadata: (userId, metadata) => set((state) => ({
      userMetadata: new Map(state.userMetadata).set(userId, metadata)
    })),

    batchSetUserMetadata: (metadata) => set({ userMetadata: new Map(metadata) }),

    prefetchUserMetadata: async (userIds) => {
      // 这里可以集成用户预取逻辑
      console.log('Prefetching metadata for users:', userIds);
    },

    // Loading state
    setLoadingState: (loading) => set({ isLoadingUserChannels: loading }),
    toggleUserSorting: () => set((state) => ({
      userSortingEnabled: !state.userSortingEnabled
    })),

    // Form management
    startCreateChannel: () => set((state) => ({
      channelForm: {
        ...state.channelForm,
        createMode: true,
        editMode: false,
        editingId: null,
      }
    })),

    startEditChannel: (channel) => set((state) => ({
      channelForm: {
        ...state.channelForm,
        createMode: false,
        editMode: true,
        editingId: channel.id,
        editDescription: channel.description || '',
        editPersistMessages: channel.persist_messages || false,
      }
    })),

    closeChannelForms: () => set((state) => ({
      channelForm: {
        ...state.channelForm,
        createMode: false,
        editMode: false,
        editingId: null,
      }
    })),

    updateFormFields: (fields) => set((state) => ({
      channelForm: { ...state.channelForm, ...fields }
    })),

    resetForm: () => set({
      channelForm: {
        createMode: false,
        editMode: false,
        editingId: null,
        name: '',
        description: '',
        persistMessages: false,
        maxAge: 24 * 60 * 60,
        maxMsgs: 1000,
        editDescription: '',
        editPersistMessages: false,
      }
    }),

    // Operations
    setDeletingChannel: (channel) => set((state) => ({
      operations: { ...state.operations, deletingChannel: channel }
    })),

    setLeavingChannel: (channel) => set((state) => ({
      operations: { ...state.operations, leavingChannel: channel }
    })),

    setManagingMembers: (channel) => set((state) => ({
      operations: { ...state.operations, managingMembers: channel }
    })),
  }))
);

// Selectors for channel data
export const useLocalChannels = () => useChannelStore((state) => state.localChannels);
export const useChannelById = (id: string) =>
  useChannelStore((state) => state.localChannels.find(c => c.id === id));
export const useChannelsByType = (type: string) =>
  useChannelStore((state) => state.localChannels.filter(c => c.type === type));
export const useUserMetadata = (userId: string) =>
  useChannelStore((state) => state.userMetadata.get(userId));

// Form selectors
export const useChannelForm = () => useChannelStore((state) => state.channelForm);
export const useChannelOperations = () => useChannelStore((state) => state.operations);