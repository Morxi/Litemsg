import { Database, Hash, Volume2, Zap } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";
import type { MouseEvent } from "react";

interface ChannelListProps {
    channels: Channel[];
    selectedChannel: string | null;
    onSelectChannel: (channelId: string) => void;
    onContextMenu: (e: MouseEvent, channel: Channel) => void;
    onMobileMenuClose: () => void;
    unreadCounts: Map<string, number>;
    isSubscribedTo: (channelId: string) => boolean;
}

export default function ChannelList({
    channels,
    selectedChannel,
    onSelectChannel,
    onContextMenu,
    onMobileMenuClose,
    unreadCounts,
    isSubscribedTo
}: ChannelListProps) {
    return (
        <div className="flex-1 overflow-y-auto">
            {channels.map((channel) => {
                const isSelected = selectedChannel === channel.id;
                const unreadCount = unreadCounts.get(channel.id) || 0;
                return (
                    <button
                        key={channel.id}
                        onClick={() => {
                            onSelectChannel(channel.id);
                            onMobileMenuClose();
                        }}
                        onContextMenu={(e) => onContextMenu(e, channel)}
                        className={`w-full flex items-center gap-2 px-4 py-2 text-left transition-colors ${
                            isSelected
                                ? 'bg-accent text-accent-foreground'
                                : 'text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground'
                        }`}
                        title={channel.persist_messages ? "Messages persisted to DB" : "Temporary messages only"}
                    >
                        <Hash className="h-4 w-4" />
                        <div className="flex-1 flex items-center justify-between gap-2">
                            <span className="text-sm truncate flex-1">{channel.name}</span>
                            <div className="flex items-center gap-1">
                                {isSubscribedTo(channel.id) && (
                                    <Volume2 className="h-3 w-3 text-green-500" />
                                )}
                                {unreadCount > 0 && (
                                    <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                                        {unreadCount > 99 ? '99+' : unreadCount}
                                    </span>
                                )}
                                {channel.persist_messages ? (
                                    <Database className="h-3 w-3 text-blue-400" />
                                ) : (
                                    <Zap className="h-3 w-3 text-yellow-400" />
                                )}
                            </div>
                        </div>
                    </button>
                );
            })}
        </div>
    );
}
