import ChannelList from "@/components/dashboard/ChannelList";
import SortableChannelList from "@/components/dashboard/SortableChannelList";
import type { Channel } from "@/hooks/useNatsClient";
import type { UserChannel } from "@/lib/api";
import type { MouseEvent } from "react";

interface SmartChannelListProps {
    channels: Channel[];
    selectedChannel: string | null;
    onSelectChannel: (channelId: string) => void;
    onContextMenu: (e: MouseEvent, channel: Channel) => void;
    onMobileMenuClose: () => void;
    unreadCounts: Map<string, number>;
    isSubscribedTo: (channelId: string) => boolean;
    isAuthenticated: boolean;

    // Props for sortable functionality
    enableUserSorting: boolean;
    userChannels: UserChannel[];
    isLoadingUserChannels: boolean;
    onChannelsReorder: (channels: UserChannel[]) => void;
}

export default function SmartChannelList({
    channels,
    selectedChannel,
    onSelectChannel,
    onContextMenu,
    onMobileMenuClose,
    unreadCounts,
    isSubscribedTo,
    isAuthenticated,
    enableUserSorting,
    userChannels,
    isLoadingUserChannels,
    onChannelsReorder = () => {},
}: SmartChannelListProps) {
    // If user sorting is enabled and we have user channels, use the sortable list
    if (enableUserSorting && !isLoadingUserChannels && userChannels.length > 0) {
        // Filter out user channels that correspond to left channels
        const visibleUserChannels = userChannels.filter(userChannel => {
            const correspondingChannel = channels.find(c => c.id === userChannel.id);
            return correspondingChannel ? !correspondingChannel.isLeft : true;
        });

        // Pinned Saved Messages (owner channels) at top
        const ownerChannels = channels.filter(c => c.type === 'owner');
        const sortedChannels = visibleUserChannels.filter(c => c.type !== 'owner');

        return (
            <div className="flex-1 overflow-y-auto">
                {isAuthenticated && ownerChannels.length > 0 && (
                    <div className="space-y-1 mb-2">
                        <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar">
                            Saved Messages
                        </div>
                        {ownerChannels.map((channel) => {
                            const isSelected = selectedChannel === channel.id;
                            const unreadCount = unreadCounts.get(channel.id) || 0;
                            return (
                                <button
                                    key={channel.id}
                                    onClick={() => { onSelectChannel(channel.id); onMobileMenuClose(); }}
                                    onContextMenu={(e) => onContextMenu(e, channel)}
                                    className={`w-full flex items-center gap-2 px-4 py-2 text-left transition-colors ${isSelected ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground'}`}
                                    title="Your personal Saved Messages"
                                >
                                    {/* bookmark icon via ChannelList/Sortable conventions not imported here; keep simple with text */}
                                    <span className="text-sm truncate flex-1">Saved Messages</span>
                                    {unreadCount > 0 && (
                                        <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                                            {unreadCount > 99 ? '99+' : unreadCount}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}

                <SortableChannelList
                    channels={sortedChannels}
                    selectedChannel={selectedChannel}
                    onSelectChannel={onSelectChannel}
                    onContextMenu={(e, userChannel) => {
                        // Find the corresponding Channel object for context menu
                        const channel = channels.find(c => c.id === userChannel.id);
                        if (channel) {
                            onContextMenu(e, channel);
                        }
                    }}
                    onMobileMenuClose={onMobileMenuClose}
                    unreadCounts={unreadCounts}
                    isSubscribedTo={isSubscribedTo}
                    onChannelsReorder={onChannelsReorder}
                />
            </div>
        );
    }

    // Filter out left channels from the display
    const visibleChannels = channels.filter(channel => !channel.isLeft);

    // Otherwise, use the standard channel list
    return (
        <ChannelList
            channels={visibleChannels}
            selectedChannel={selectedChannel}
            onSelectChannel={onSelectChannel}
            onContextMenu={onContextMenu}
            onMobileMenuClose={onMobileMenuClose}
            unreadCounts={unreadCounts}
            isSubscribedTo={isSubscribedTo}
            isAuthenticated={isAuthenticated}
        />
    );
}
