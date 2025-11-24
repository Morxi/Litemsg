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

        // Remove owner channels as they are now handled by the Saved Message page
        const sortedChannels = visibleUserChannels.filter(c => c.type !== 'owner');

        return (
            <div className="flex-1 overflow-y-auto">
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
