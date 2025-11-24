import type { ReactNode, MouseEvent } from "react";
import { useRef, useEffect } from "react";
import ChannelContextMenu from "@/components/dashboard/ChannelContextMenu";
import MessageContextMenu from "@/components/dashboard/MessageContextMenu";
import type { Channel } from "@/hooks/useNatsClient";
import type { Message as DashboardMessage } from "./types";

interface ContextMenuState {
  x: number;
  y: number;
  channel: Channel;
}

interface MessageContextMenuState {
  x: number;
  y: number;
  message: DashboardMessage;
  channelName?: string;
}

interface ContextMenuManagerProps {
  children: (props: {
    channelContextMenuRef: React.RefObject<HTMLDivElement | null>;
    messageContextMenuRef: React.RefObject<HTMLDivElement | null>;
    onChannelContextMenu: (e: MouseEvent, channel: Channel) => void;
    onMessageContextMenu: (e: MouseEvent, message: DashboardMessage, channel?: Channel) => void;
  }) => ReactNode;

  channelContextMenu: ContextMenuState | null;
  messageContextMenu: MessageContextMenuState | null;
  setChannelContextMenu: (menu: ContextMenuState | null) => void;
  setMessageContextMenu: (menu: MessageContextMenuState | null) => void;
  localChannels: Channel[];
  selectedChannel: string | null;

  // Channel context menu actions
  onEditDialog: (channel: Channel) => void;
  onBotDialog: (channel: Channel) => void;
  onMemberDialog: (channel: Channel) => void;
  onDeleteDialog: (channel: Channel) => void;
  onLeaveDialog: (channel: Channel) => void;

  // Message context menu actions
  onEditMessageDialog: () => void;
  onDeleteMessage: (message: DashboardMessage) => void;

  // Push notification props
  isPushSupported: boolean;
  isSubscribedTo: (topic: string) => boolean;
  subscribePush: (topic: string) => Promise<void>;
  unsubscribePush: (topic: string) => Promise<void>;
  isPushLoading: boolean;
  isAdmin: boolean;
  nickname: string | null;
}

/**
 * ContextMenuManager - 封装 ChannelContextMenu 与 MessageContextMenu 的 refs 与 open/close 逻辑
 * 集中处理所有上下文菜单相关的状态和事件处理
 */
export default function ContextMenuManager({
  children,
  channelContextMenu,
  messageContextMenu,
  setChannelContextMenu,
  setMessageContextMenu,
  localChannels,
  selectedChannel,
  onEditDialog,
  onBotDialog,
  onMemberDialog,
  onDeleteDialog,
  onLeaveDialog,
  onEditMessageDialog,
  onDeleteMessage,
  isPushSupported,
  isSubscribedTo,
  subscribePush,
  unsubscribePush,
  isPushLoading,
  isAdmin,
  nickname
}: ContextMenuManagerProps) {
  const channelContextMenuRef = useRef<HTMLDivElement>(null);
  const messageContextMenuRef = useRef<HTMLDivElement>(null);

  // Channel context menu handler
  const handleChannelContextMenu = (e: MouseEvent, channel: Channel) => {
    e.preventDefault();
    setChannelContextMenu({
      x: e.clientX,
      y: e.clientY,
      channel
    });
  };

  // Message context menu handler
  const handleMessageContextMenu = (e: MouseEvent, message: DashboardMessage, channel?: Channel) => {
    e.preventDefault();

    // Only show context menu for persistent channels
    const targetChannel = channel || localChannels.find(c => c.id === selectedChannel);
    if (!targetChannel?.persist_messages) return;

    setMessageContextMenu({
      x: e.clientX,
      y: e.clientY,
      message,
      channelName: targetChannel.name
    });
  };

  // Close context menu when clicking outside
  useEffect(() => {
    const handleClick = (e: Event) => {
      if (channelContextMenuRef.current && !channelContextMenuRef.current.contains(e.target as Node)) {
        setChannelContextMenu(null);
      }
      if (messageContextMenuRef.current && !messageContextMenuRef.current.contains(e.target as Node)) {
        setMessageContextMenu(null);
      }
    };

    document.addEventListener("click", handleClick);
    return () => {
      document.removeEventListener("click", handleClick);
    };
  }, [setChannelContextMenu, setMessageContextMenu]);

  return (
    <>
      {children({
        channelContextMenuRef,
        messageContextMenuRef,
        onChannelContextMenu: handleChannelContextMenu,
        onMessageContextMenu: handleMessageContextMenu
      })}

      {/* Channel Context Menu */}
      <ChannelContextMenu
        contextMenu={channelContextMenu}
        contextMenuRef={channelContextMenuRef}
        isPushSupported={isPushSupported}
        isSubscribedTo={isSubscribedTo}
        subscribePush={subscribePush}
        unsubscribePush={unsubscribePush}
        isPushLoading={isPushLoading}
        isAdmin={isAdmin}
        openEditDialog={onEditDialog}
        openBotDialog={onBotDialog}
        openMemberDialog={onMemberDialog}
        openDeleteDialog={onDeleteDialog}
        openLeaveDialog={onLeaveDialog}
        onClose={() => setChannelContextMenu(null)}
      />

      {/* Message Context Menu */}
      <MessageContextMenu
        contextMenu={messageContextMenu}
        contextMenuRef={messageContextMenuRef}
        nickname={nickname}
        openEditMessageDialog={onEditMessageDialog}
        onDeleteMessage={onDeleteMessage}
        selectedChannelName={messageContextMenu?.channelName || ''}
      />
    </>
  );
}
