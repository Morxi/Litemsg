import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type { Channel } from "@/hooks/useNatsClient";

// 会话域 - 负责当前会话的核心状态
interface SessionState {
  // 当前会话状态
  currentChannel: string | null;
  messageInput: string;
  autoSwitchOnNewMessage: boolean;

  // 未读状态
  unreadCounts: Map<string, number>;
  lastReadTimestamps: Map<string, string>;

  // 消息编辑状态
  editingMessage: {
    id: string | null;
    content: string;
    dialogOpen: boolean;
  };

  // 上传状态
  uploadingFiles: any[];
}

interface SessionActions {
  // Channel management
  setCurrentChannel: (channelId: string | null) => void;
  setMessageInput: (input: string) => void;
  toggleAutoSwitch: () => void;

  // Unread management
  setUnreadCount: (channelId: string, count: number) => void;
  incrementUnreadCount: (channelId: string) => void;
  clearUnreadCount: (channelId: string) => void;
  setLastReadTimestamp: (channelId: string, timestamp: string) => void;

  // Message editing
  startEditingMessage: (id: string, content: string) => void;
  stopEditingMessage: () => void;
  setEditContent: (content: string) => void;

  // File upload
  setUploadingFiles: (files: any[]) => void;
  addUploadingFile: (file: any) => void;
  removeUploadingFile: (fileId: string) => void;
}

export const useSessionStore = create<SessionState & SessionActions>()(
  subscribeWithSelector((set, get) => ({
    // Initial state
    currentChannel: null,
    messageInput: '',
    autoSwitchOnNewMessage: true,
    unreadCounts: new Map(),
    lastReadTimestamps: new Map(),
    editingMessage: {
      id: null,
      content: '',
      dialogOpen: false,
    },
    uploadingFiles: [],

    // Channel management
    setCurrentChannel: (channelId) => set({ currentChannel: channelId }),
    setMessageInput: (input) => set({ messageInput: input }),
    toggleAutoSwitch: () => set((state) => ({
      autoSwitchOnNewMessage: !state.autoSwitchOnNewMessage
    })),

    // Unread management
    setUnreadCount: (channelId, count) => set((state) => ({
      unreadCounts: new Map(state.unreadCounts).set(channelId, count)
    })),

    incrementUnreadCount: (channelId) => set((state) => {
      const current = state.unreadCounts.get(channelId) || 0;
      return {
        unreadCounts: new Map(state.unreadCounts).set(channelId, current + 1)
      };
    }),

    clearUnreadCount: (channelId) => set((state) => {
      const newCounts = new Map(state.unreadCounts);
      newCounts.delete(channelId);
      return { unreadCounts: newCounts };
    }),

    setLastReadTimestamp: (channelId, timestamp) => set((state) => ({
      lastReadTimestamps: new Map(state.lastReadTimestamps).set(channelId, timestamp)
    })),

    // Message editing
    startEditingMessage: (id, content) => set({
      editingMessage: { id, content, dialogOpen: true }
    }),

    stopEditingMessage: () => set({
      editingMessage: { id: null, content: '', dialogOpen: false }
    }),

    setEditContent: (content) => set((state) => ({
      editingMessage: { ...state.editingMessage, content }
    })),

    // File upload
    setUploadingFiles: (files) => set({ uploadingFiles: files }),
    addUploadingFile: (file) => set((state) => ({
      uploadingFiles: [...state.uploadingFiles, file]
    })),
    removeUploadingFile: (fileId) => set((state) => ({
      uploadingFiles: state.uploadingFiles.filter(f => f.id !== fileId)
    })),
  }))
);

// Computed selectors
export const useCurrentChannel = () => useSessionStore((state) => state.currentChannel);
export const useUnreadCount = (channelId: string) =>
  useSessionStore((state) => state.unreadCounts.get(channelId) || 0);

export const useChannelUnreadTotal = () => useSessionStore((state) =>
  Array.from(state.unreadCounts.values()).reduce((sum, count) => sum + count, 0)
);

export const useCurrentChannelInfo = (channels: Channel[]) => {
  const currentChannel = useCurrentChannel();
  return useSessionStore((state) => {
    if (!currentChannel) return null;
    return channels.find(c => c.id === currentChannel) || null;
  });
};