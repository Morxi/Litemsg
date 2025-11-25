import { create } from "zustand";

import type { BotConfig, Message } from "@/components/dashboard/types";
import type { Channel } from "@/hooks/useNatsClient";
import type { UserChannel, Conversation } from "@/lib/api";
import type { ChannelType, ExplicitChannelType } from "@/hooks/useChannelInfo";

type ContextMenuState = { x: number; y: number; channel: Channel } | null;
type MessageContextMenuState = { x: number; y: number; message: Message } | null;
type UserMetadata = { is_admin: boolean; avatar?: string | null; id?: string };
type StateUpdater<T> = T | ((prev: T) => T);

const AUTO_SWITCH_STORAGE_KEY = "litechat-auto-switch";

const readAutoSwitch = () => {
    if (typeof window === "undefined") {
        return true;
    }
    try {
        const stored = window.localStorage.getItem(AUTO_SWITCH_STORAGE_KEY);
        return stored !== null ? JSON.parse(stored) : true;
    } catch {
        return true;
    }
};

const persistAutoSwitch = (value: boolean) => {
    if (typeof window === "undefined") {
        return;
    }
    try {
        window.localStorage.setItem(AUTO_SWITCH_STORAGE_KEY, JSON.stringify(value));
    } catch {
        // Ignore storage issues - component will log when toggled.
    }
};

const resolveUpdater = <T>(updater: StateUpdater<T>, previous: T): T => {
    return typeof updater === "function" ? (updater as (prev: T) => T)(previous) : updater;
};

interface DashboardState {
    isSettingsOpen: boolean;
    setIsSettingsOpen: (value: boolean) => void;
    isExportKeyOpen: boolean;
    setIsExportKeyOpen: (value: boolean) => void;
    showPrivateKey: boolean;
    setShowPrivateKey: (value: boolean) => void;
    copySuccess: boolean;
    setCopySuccess: (value: boolean) => void;
    autoSwitchOnNewMessage: boolean;
    setAutoSwitchOnNewMessage: (value: boolean) => void;
    toggleAutoSwitch: () => void;
    selectedChannel: string | null;
    setSelectedChannel: (value: string | null) => void;
    messageInput: string;
    setMessageInput: (value: string) => void;
    channelDialogOpen: boolean;
    setChannelDialogOpen: (value: boolean) => void;
    editChannelDialogOpen: boolean;
    setEditChannelDialogOpen: (value: boolean) => void;
    newChannelName: string;
    setNewChannelName: (value: string) => void;
    newChannelDescription: string;
    setNewChannelDescription: (value: string) => void;
    persistMessages: boolean;
    setPersistMessages: (value: boolean) => void;
    maxAge: number;
    setMaxAge: (value: number) => void;
    maxMsgs: number;
    setMaxMsgs: (value: number) => void;
    editChannelId: string | null;
    setEditChannelId: (value: string | null) => void;
    editChannelDescription: string;
    setEditChannelDescription: (value: string) => void;
    editPersistMessages: boolean;
    setEditPersistMessages: (value: boolean) => void;
    errorMessage: string;
    setErrorMessage: (value: string) => void;
    showServerStats: boolean;
    setShowServerStats: (value: boolean) => void;
    deleteChannelDialogOpen: boolean;
    setDeleteChannelDialogOpen: (value: boolean) => void;
    channelToDelete: Channel | null;
    setChannelToDelete: (channel: Channel | null) => void;
    leaveChannelDialogOpen: boolean;
    setLeaveChannelDialogOpen: (value: boolean) => void;
    channelToLeave: Channel | null;
    setChannelToLeave: (channel: Channel | null) => void;
    contextMenu: ContextMenuState;
    setContextMenu: (value: ContextMenuState) => void;
    botDialogOpen: boolean;
    setBotDialogOpen: (value: boolean) => void;
    createBotDialogOpen: boolean;
    setCreateBotDialogOpen: (value: boolean) => void;
    botManageChannel: Channel | null;
    setBotManageChannel: (channel: Channel | null) => void;
    bots: BotConfig[];
    setBots: (bots: BotConfig[]) => void;
    newBotName: string;
    setNewBotName: (value: string) => void;
    newBotDescription: string;
    setNewBotDescription: (value: string) => void;
    botError: string;
    setBotError: (value: string) => void;
    isDragging: boolean;
    setIsDragging: (value: boolean) => void;
    uploadingFiles: string[];
    setUploadingFiles: (updater: StateUpdater<string[]>) => void;
    messageContextMenu: MessageContextMenuState;
    setMessageContextMenu: (value: MessageContextMenuState) => void;
    editMessageDialogOpen: boolean;
    setEditMessageDialogOpen: (value: boolean) => void;
    editingMessage: Message | null;
    setEditingMessage: (value: Message | null) => void;
    editMessageContent: string;
    setEditMessageContent: (value: string) => void;
    unreadCounts: Map<string, number>;
    setUnreadCounts: (updater: StateUpdater<Map<string, number>>) => void;
    lastReadTimestamp: Map<string, string>;
    setLastReadTimestamp: (updater: StateUpdater<Map<string, string>>) => void;
    userMetadataMap: Map<string, UserMetadata>;
    setUserMetadataMap: (updater: StateUpdater<Map<string, UserMetadata>>) => void;
    mobileMenuOpen: boolean;
    setMobileMenuOpen: (value: boolean) => void;
    localChannels: Channel[];
    setLocalChannels: (channels: Channel[]) => void;
    userChannels: UserChannel[];
    setUserChannels: (channels: UserChannel[]) => void;
    conversations: Map<string, Conversation>;
    setConversation: (id: string, conversation: Conversation) => void;
    getConversation: (id: string) => Conversation | undefined;
    isLoadingUserChannels: boolean;
    setIsLoadingUserChannels: (value: boolean) => void;
    enableUserSorting: boolean;
    setEnableUserSorting: (value: boolean) => void;
    showChannelExplorer: boolean;
    setShowChannelExplorer: (show: boolean) => void;
    memberDialogOpen: boolean;
    setMemberDialogOpen: (value: boolean) => void;
    manageMemberChannel: Channel | null;
    setManageMemberChannel: (channel: Channel | null) => void;
    connected: boolean;
    setConnected: (value: boolean) => void;
    messages: Map<string, any[]>;
    setMessages: (updater: StateUpdater<Map<string, any[]>>) => void;
    // Chat area specific state
    nickname: string | null;
    setNickname: (value: string | null) => void;
    fileInputRef: React.RefObject<HTMLInputElement | null>;
    setFileInputRef: (ref: React.RefObject<HTMLInputElement | null>) => void;
    messagePlaceholder: string;
    setMessagePlaceholder: (value: string) => void;
    onLoadMoreMessages: (channelId: string, offset: number, limit: number) => Promise<any[]>;
    setOnLoadMoreMessages: (fn: (channelId: string, offset: number, limit: number) => Promise<any[]>) => void;
    canUpload: boolean;
    setCanUpload: (value: boolean) => void;
    canSendMessages: boolean;
    setCanSendMessages: (value: boolean) => void;
    // Channel type cache for known channels
    channelTypeCache: Map<string, { uiType: ChannelType; apiType: ExplicitChannelType | 'special' }>;
    setChannelTypeCache: (updater: StateUpdater<Map<string, { uiType: ChannelType; apiType: ExplicitChannelType | 'special' }>>) => void;
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
    isSettingsOpen: false,
    setIsSettingsOpen: (value) => set({ isSettingsOpen: value }),
    isExportKeyOpen: false,
    setIsExportKeyOpen: (value) => set({ isExportKeyOpen: value }),
    showPrivateKey: false,
    setShowPrivateKey: (value) => set({ showPrivateKey: value }),
    copySuccess: false,
    setCopySuccess: (value) => set({ copySuccess: value }),
    autoSwitchOnNewMessage: readAutoSwitch(),
    setAutoSwitchOnNewMessage: (value) => {
        persistAutoSwitch(value);
        set({ autoSwitchOnNewMessage: value });
    },
    toggleAutoSwitch: () => {
        const next = !get().autoSwitchOnNewMessage;
        persistAutoSwitch(next);
        set({ autoSwitchOnNewMessage: next });
    },
    selectedChannel: null,
    setSelectedChannel: (value) => set({ selectedChannel: value }),
    messageInput: "",
    setMessageInput: (value) => set({ messageInput: value }),
    channelDialogOpen: false,
    setChannelDialogOpen: (value) => set({ channelDialogOpen: value }),
    editChannelDialogOpen: false,
    setEditChannelDialogOpen: (value) => set({ editChannelDialogOpen: value }),
    newChannelName: "",
    setNewChannelName: (value) => set({ newChannelName: value }),
    newChannelDescription: "",
    setNewChannelDescription: (value) => set({ newChannelDescription: value }),
    persistMessages: true,
    setPersistMessages: (value) => set({ persistMessages: value }),
    maxAge: 7,
    setMaxAge: (value) => set({ maxAge: value }),
    maxMsgs: 1000,
    setMaxMsgs: (value) => set({ maxMsgs: value }),
    editChannelId: null,
    setEditChannelId: (value) => set({ editChannelId: value }),
    editChannelDescription: "",
    setEditChannelDescription: (value) => set({ editChannelDescription: value }),
    editPersistMessages: true,
    setEditPersistMessages: (value) => set({ editPersistMessages: value }),
    errorMessage: "",
    setErrorMessage: (value) => set({ errorMessage: value }),
    showServerStats: false,
    setShowServerStats: (value) => set({ showServerStats: value }),
    deleteChannelDialogOpen: false,
    setDeleteChannelDialogOpen: (value) => set({ deleteChannelDialogOpen: value }),
    channelToDelete: null,
    setChannelToDelete: (channel) => set({ channelToDelete: channel }),
    leaveChannelDialogOpen: false,
    setLeaveChannelDialogOpen: (value) => set({ leaveChannelDialogOpen: value }),
    channelToLeave: null,
    setChannelToLeave: (channel) => set({ channelToLeave: channel }),
    contextMenu: null,
    setContextMenu: (value) => set({ contextMenu: value }),
    botDialogOpen: false,
    setBotDialogOpen: (value) => set({ botDialogOpen: value }),
    createBotDialogOpen: false,
    setCreateBotDialogOpen: (value) => set({ createBotDialogOpen: value }),
    botManageChannel: null,
    setBotManageChannel: (channel) => set({ botManageChannel: channel }),
    bots: [],
    setBots: (bots) => set({ bots }),
    newBotName: "",
    setNewBotName: (value) => set({ newBotName: value }),
    newBotDescription: "",
    setNewBotDescription: (value) => set({ newBotDescription: value }),
    botError: "",
    setBotError: (value) => set({ botError: value }),
    isDragging: false,
    setIsDragging: (value) => set({ isDragging: value }),
    uploadingFiles: [],
    setUploadingFiles: (updater) =>
        set((state) => ({
            uploadingFiles: resolveUpdater(updater, state.uploadingFiles),
        })),
    messageContextMenu: null,
    setMessageContextMenu: (value) => set({ messageContextMenu: value }),
    editMessageDialogOpen: false,
    setEditMessageDialogOpen: (value) => set({ editMessageDialogOpen: value }),
    editingMessage: null,
    setEditingMessage: (value) => set({ editingMessage: value }),
    editMessageContent: "",
    setEditMessageContent: (value) => set({ editMessageContent: value }),
    unreadCounts: new Map(),
    setUnreadCounts: (updater) =>
        set((state) => ({
            unreadCounts: resolveUpdater(updater, state.unreadCounts),
        })),
    lastReadTimestamp: new Map(),
    setLastReadTimestamp: (updater) =>
        set((state) => ({
            lastReadTimestamp: resolveUpdater(updater, state.lastReadTimestamp),
        })),
    userMetadataMap: new Map(),
    setUserMetadataMap: (updater) =>
        set((state) => ({
            userMetadataMap: resolveUpdater(updater, state.userMetadataMap),
        })),
    mobileMenuOpen: false,
    setMobileMenuOpen: (value) => set({ mobileMenuOpen: value }),
    localChannels: [],
    setLocalChannels: (channels) => set({ localChannels: channels }),
    userChannels: [],
    setUserChannels: (channels) => set({ userChannels: channels }),
    conversations: new Map(),
    setConversation: (id, conversation) =>
        set((state) => {
            const newConversations = new Map(state.conversations);
            newConversations.set(id, conversation);
            return { conversations: newConversations };
        }),
    getConversation: (id) => {
        return get().conversations.get(id);
    },
    isLoadingUserChannels: false,
    setIsLoadingUserChannels: (value) => set({ isLoadingUserChannels: value }),
    enableUserSorting: false,
    setEnableUserSorting: (value) => set({ enableUserSorting: value }),
    showChannelExplorer: false,
    setShowChannelExplorer: (value) => set({ showChannelExplorer: value }),
    memberDialogOpen: false,
    setMemberDialogOpen: (value) => set({ memberDialogOpen: value }),
    manageMemberChannel: null,
    setManageMemberChannel: (channel) => set({ manageMemberChannel: channel }),
    connected: false,
    setConnected: (value) => set({ connected: value }),
    messages: new Map(),
    setMessages: (updater) =>
        set((state) => ({
            messages: resolveUpdater(updater, state.messages),
        })),
    // Chat area specific state
    nickname: null,
    setNickname: (value) => set({ nickname: value }),
    fileInputRef: { current: null },
    setFileInputRef: (ref) => set({ fileInputRef: ref }),
    messagePlaceholder: "Type a message...",
    setMessagePlaceholder: (value) => set({ messagePlaceholder: value }),
    onLoadMoreMessages: async () => [],
    setOnLoadMoreMessages: (fn) => set({ onLoadMoreMessages: fn }),
    canUpload: false,
    setCanUpload: (value) => set({ canUpload: value }),
    canSendMessages: false,
    setCanSendMessages: (value) => set({ canSendMessages: value }),
    // Channel type cache for known channels
    channelTypeCache: new Map(),
    setChannelTypeCache: (updater) =>
        set((state) => ({
            channelTypeCache: resolveUpdater(updater, state.channelTypeCache),
        })),
}));
