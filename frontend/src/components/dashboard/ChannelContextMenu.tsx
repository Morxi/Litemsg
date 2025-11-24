import type { Channel } from "@/hooks/useNatsClient";
import { Bot, Edit, Trash2, Users, Volume2, LogOut } from "lucide-react";
import type { RefObject } from "react";

interface ChannelContextMenuProps {
    contextMenu: { x: number; y: number; channel: Channel } | null;
    contextMenuRef: RefObject<HTMLDivElement | null>;
    isPushSupported: boolean;
    isSubscribedTo: (channelId: string) => boolean;
    subscribePush: (channelId: string) => void;
    unsubscribePush: (channelId: string) => void;
    isPushLoading: boolean;
    isAdmin: boolean;
    openEditDialog: (channel: Channel) => void;
    openBotDialog: (channel: Channel) => void;
    openMemberDialog: (channel: Channel) => void;
    openDeleteDialog: (channel: Channel) => void;
    openLeaveDialog: (channel: Channel) => void;
    onClose: () => void;
}

export default function ChannelContextMenu({
    contextMenu,
    contextMenuRef,
    isPushSupported,
    isSubscribedTo,
    subscribePush,
    unsubscribePush,
    isPushLoading,
    isAdmin,
    openEditDialog,
    openBotDialog,
    openMemberDialog,
    openDeleteDialog,
    openLeaveDialog,
    onClose
}: ChannelContextMenuProps) {
    if (!contextMenu) return null;

    const { channel, x, y } = contextMenu;
    const subscribed = isSubscribedTo(channel.id);

    return (
        <div
            ref={contextMenuRef}
            className="fixed z-50 w-56 min-w-[8rem] overflow-hidden rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95"
            style={{ top: y, left: x }}
        >
            <div className="px-2 py-1.5 text-sm font-semibold text-foreground">
                #{channel.name}
            </div>
            <div className="h-px bg-border my-1" />

            {isPushSupported && (
                <>
                    {subscribed ? (
                        <button
                            className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                            onClick={() => {
                                unsubscribePush(channel.id);
                                onClose();
                            }}
                            disabled={isPushLoading}
                        >
                            <Volume2 className="mr-2 h-4 w-4 opacity-50" />
                            Unsubscribe
                        </button>
                    ) : (
                        <button
                            className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                            onClick={() => {
                                subscribePush(channel.id);
                                onClose();
                            }}
                            disabled={isPushLoading}
                        >
                            <Volume2 className="mr-2 h-4 w-4" />
                            Subscribe
                        </button>
                    )}
                    <div className="h-px bg-border my-1" />
                </>
            )}

            {isAdmin ? (
                <>
                    {/* Admin-only actions for regular channels */}
                    {channel.type !== 'private_message' && (
                        <>
                            <button
                                className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                                onClick={() => openEditDialog(channel)}
                            >
                                <Edit className="mr-2 h-4 w-4" />
                                Edit Channel
                            </button>

                            <button
                                className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                                onClick={() => openBotDialog(channel)}
                            >
                                <Bot className="mr-2 h-4 w-4" />
                                Manage Bots
                            </button>

                            <button
                                className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                                onClick={() => openMemberDialog(channel)}
                            >
                                <Users className="mr-2 h-4 w-4" />
                                Manage Members
                            </button>

                            <div className="h-px bg-border my-1" />
                        </>
                    )}

                    {/* Admin can both leave and delete channels - separate options */}
                    <button
                        className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-orange-600 hover:text-orange-50 text-orange-600 w-full text-left"
                        onClick={() => openLeaveDialog(channel)}
                    >
                        <LogOut className="mr-2 h-4 w-4" />
                        {channel.type === 'private_message' ? 'Leave Chat' : 'Leave Channel'}
                    </button>

                    {/* Admin can delete regular channels (but not private chats) */}
                    {channel.type !== 'private_message' && (
                        <button
                            className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-destructive hover:text-destructive-foreground text-destructive w-full text-left"
                            onClick={() => openDeleteDialog(channel)}
                        >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete Channel
                        </button>
                    )}
                </>
            ) : (
                <>
                    {/* For non-admin users, only show leave option */}
                    <button
                        className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-orange-600 hover:text-orange-50 text-orange-600 w-full text-left"
                        onClick={() => openLeaveDialog(channel)}
                    >
                        <LogOut className="mr-2 h-4 w-4" />
                        {channel.type === 'private_message' ? 'Leave Chat' : 'Leave Channel'}
                    </button>

                    {/* Show no actions message if push is not supported */}
                    {!isPushSupported && (
                        <button
                            className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left text-muted-foreground cursor-not-allowed"
                            disabled
                        >
                            No actions available
                        </button>
                    )}
                </>
            )}
        </div>
    );
}
