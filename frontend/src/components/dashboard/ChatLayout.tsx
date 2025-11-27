import type { ReactNode } from "react";
import { type Location } from "react-router-dom";
import { type LucideIcon } from "lucide-react";
import ChannelSidebar from "@/components/dashboard/ChannelSidebar";
import ChannelHeader from "@/components/dashboard/ChannelHeader";
import ChatArea from "@/components/dashboard/ChatArea";
import SavedMessageChatArea from "@/components/dashboard/SavedMessageChatArea";
import DiscoverChatArea from "@/components/dashboard/DiscoverChatArea";
import StatsSidebar from "@/components/dashboard/StatsSidebar";
import type { BotConfig, Message } from "./types";
import type { Channel } from "@/lib/natsClient";
import type { UserChannel } from "@/lib/api";

interface ChatLayoutProps {
  /**
   * Mobile menu state
   */
  mobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;

  /**
   * Channel sidebar props
   */
  sidebarProps: {
    isAdmin: boolean;
    channelDialogOpen: boolean;
    setChannelDialogOpen: (open: boolean) => void;
    newChannelName: string;
    setNewChannelName: (name: string) => void;
    newChannelDescription: string;
    setNewChannelDescription: (desc: string) => void;
    persistMessages: boolean;
    setPersistMessages: (persist: boolean) => void;
    maxAge: number;
    setMaxAge: (age: number) => void;
    maxMsgs: number;
    setMaxMsgs: (msgs: number) => void;
    errorMessage: string;
    setErrorMessage: (msg: string) => void;
    onCreateChannel: () => Promise<void>;
    deleteChannelDialogOpen: boolean;
    setDeleteChannelDialogOpen: (open: boolean) => void;
    channelToDelete: Channel | null;
    onDeleteChannel: () => Promise<void>;
    onCancelDeleteChannel: () => void;
    leaveChannelDialogOpen: boolean;
    setLeaveChannelDialogOpen: (open: boolean) => void;
    channelToLeave: Channel | null;
    onLeaveChannel: () => Promise<void>;
    onCancelLeaveChannel: () => void;
    memberDialogOpen: boolean;
    setMemberDialogOpen: (open: boolean) => void;
    manageMemberChannel: Channel | null;
    botDialogOpen: boolean;
    setBotDialogOpen: (open: boolean) => void;
    botManageChannel: Channel | null;
    bots: BotConfig[];
    createBotDialogOpen: boolean;
    setCreateBotDialogOpen: (open: boolean) => void;
    newBotName: string;
    setNewBotName: (name: string) => void;
    newBotDescription: string;
    setNewBotDescription: (desc: string) => void;
    botError: string;
    setBotError: (error: string) => void;
    onCreateBot: () => void;
    onDeleteBot: (botId: string) => void;
    onToggleBot: (botId: string, enabled: boolean) => void;
    onRegenerateToken: (botId: string) => void;
    copyToClipboard: (text: string) => void;
    editMessageDialogOpen: boolean;
    setEditMessageDialogOpen: (open: boolean) => void;
    editMessageContent: string;
    setEditMessageContent: (content: string) => void;
    onEditMessage: () => void;
    editChannelDialogOpen: boolean;
    setEditChannelDialogOpen: (open: boolean) => void;
    editChannelId: string | null;
    editChannelDescription: string;
    setEditChannelDescription: (desc: string) => void;
    editPersistMessages: boolean;
    setEditPersistMessages: (persist: boolean) => void;
    onUpdateChannel: () => Promise<void>;
    channels: Channel[];
    selectedChannel: string | null;
    onSelectChannel: (channelId: string) => void;
    onChannelJoined?: (channelId: string) => void;
    onContextMenu: (e: React.MouseEvent, channel: Channel) => void;
    unreadCounts: Map<string, number>;
    isSubscribedTo: (topic: string) => boolean;
    sidebarFooterProps: {
    isSettingsOpen: boolean;
    setIsSettingsOpen: (open: boolean) => void;
    isExportKeyOpen: boolean;
    setIsExportKeyOpen: (open: boolean) => void;
    showPrivateKey: boolean;
    setShowPrivateKey: (show: boolean) => void;
    copySuccess: boolean;
    showRegisterDialog: boolean;
    nickname?: string | null;
    avatar?: string | null;
    isAuthenticated: boolean;
    isAdmin: boolean;
    userId?: string | null;
    hasLocalKeys: boolean;
    connected: boolean;
    selectedChannel?: string | null;
    selectedChannelInfo?: Channel | null;
    isPushSupported: boolean;
    isSubscribedTo: (channelId: string) => boolean;
    subscribePush: (channelId: string) => void;
    unsubscribePush: (channelId: string) => void;
    isPushLoading: boolean;
    location: Location;
    refreshAuth: () => void;
    logout: () => void;
    getPrivateKey: () => string | null;
    handleCopyPrivateKey: () => Promise<void>;
    handleDownloadPrivateKey: () => void;
    navItems: { href: string; label: string; icon: LucideIcon }[];
    updateAvatar: (avatarUrl: string | null) => Promise<void>;
    autoSwitchOnNewMessage: boolean;
    toggleAutoSwitch: () => void;
    [key: string]: unknown;
};
    enableUserSorting: boolean;
    userChannels: UserChannel[];
    isLoadingUserChannels: boolean;
    onChannelsReorder: (channels: UserChannel[]) => void;
    isAuthenticated: boolean;
  };

  /**
   * Channel header props
   */
  headerProps: {
    onMobileMenuClick: () => void;
    title: string;
    description: string;
    selectedChannelInfo: Channel | null;
    showServerStats: boolean;
    onToggleServerStats: () => void;
  };

  /**
   * Chat area props
   */
  chatAreaProps: {
    isDragging: boolean;
    selectedChannel: string | null;
    isAuthenticated: boolean;
    selectedChannelInfo: Channel | null;
    onDragEnter: (e: React.DragEvent) => void;
    onDragLeave: (e: React.DragEvent) => void;
    onDragOver: (e: React.DragEvent) => void;
    onDrop: (e: React.DragEvent) => void;
    currentMessages: Message[];
    uploadingFiles: string[];
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>;
    onMessageContextMenu: (e: React.MouseEvent, message: Message) => void;
    fileInputRef: React.RefObject<HTMLInputElement>;
    onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onSendMessage: (e: React.FormEvent) => void;
    messageInput: string;
    onMessageInputChange: (value: string) => void;
    messagePlaceholder: string;
    connected: boolean;     // NATS连接状态（用于显示）
    canSend: boolean;       // 是否可以发送消息
    nickname: string | null;
    // 虚拟列表相关props
    onLoadMoreMessages: (channelId: string, offset: number, limit: number) => Promise<Message[]>;
  };

  /**
   * Stats sidebar props
   */
  statsProps: {
    open: boolean;
    onClose: () => void;
    totalMessages: number;
    currentChannelMessages: number;
    activeUsers: number;
    connected: boolean;
  };

  /**
   * Context menus
   */
  contextMenus: ReactNode;
}

/**
 * ChatLayout - 组合 ChannelSidebar/ChatArea/StatsSidebar
 * 仅关注布局与 props 传递
 */
export default function ChatLayout({
  mobileMenuOpen,
  onCloseMobileMenu,
  sidebarProps,
  headerProps,
  chatAreaProps,
  statsProps,
  contextMenus
}: ChatLayoutProps) {
  return (
    <>
      <div className="flex h-full">
        {/* Mobile Backdrop */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 bg-black/50 z-40 md:hidden"
            onClick={onCloseMobileMenu}
          />
        )}

        <ChannelSidebar
          mobileMenuOpen={mobileMenuOpen}
          onCloseMobileMenu={onCloseMobileMenu}
          {...sidebarProps}
        />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col bg-background min-w-0">
          <ChannelHeader {...headerProps} />

          <div className="flex-1 overflow-hidden">
            <div className="h-full flex">
              {/* Render different chat areas based on selected channel */}
              {chatAreaProps.selectedChannel === "saved-messages" ? (
                <SavedMessageChatArea
                  selectedChannel={chatAreaProps.selectedChannel}
                />
              ) : chatAreaProps.selectedChannel === "discover" ? (
                <DiscoverChatArea
                  selectedChannel={chatAreaProps.selectedChannel}
                  onChannelSelected={sidebarProps.onSelectChannel}
                  {...(sidebarProps.onChannelJoined && { onChannelJoined: sidebarProps.onChannelJoined })}
                />
              ) : (
                <ChatArea {...chatAreaProps} />
              )}
              <StatsSidebar {...statsProps} />
            </div>
          </div>
        </div>
      </div>

      {/* Context Menus */}
      {contextMenus}
    </>
  );
}
