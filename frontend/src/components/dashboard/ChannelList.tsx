import type { Channel } from "@/hooks/useNatsClient";
import { getPublicKey } from "@/lib/crypto";
import { Database, Hash, MessageSquare, User, Users, Volume2, Zap } from "lucide-react";
import type { MouseEvent } from "react";

interface ChannelListProps {
    channels: Channel[];
    selectedChannel: string | null;
    onSelectChannel: (channelId: string) => void;
    onContextMenu: (e: MouseEvent, channel: Channel) => void;
    onMobileMenuClose: () => void;
    unreadCounts: Map<string, number>;
    isSubscribedTo: (channelId: string) => boolean;
    isAuthenticated: boolean;
}

export default function ChannelList({
    channels,
    selectedChannel,
    onSelectChannel,
    onContextMenu,
    onMobileMenuClose,
    unreadCounts,
    isSubscribedTo,
    isAuthenticated
}: ChannelListProps) {

    // Group channels by type
    const publicChannels = channels.filter(ch => ch.type === 'public');
    const privateChannels = channels.filter(ch => ch.type === 'public' && ch.is_private);
    const dmChannels = channels.filter(ch => ch.type === 'dm');
    const ownerChannels = channels.filter(ch => ch.type === 'owner');

    const ChannelItem = ({ channel }: { channel: Channel }) => {
        const isSelected = selectedChannel === channel.id;
        const unreadCount = unreadCounts.get(channel.id) || 0;

        // Determine icon based on channel type
        let Icon = Hash;
        if (channel.type === 'dm') {
            Icon = User;
        } else if (channel.type === 'owner') {
            Icon = MessageSquare;
        } else if (channel.is_private) {
            Icon = Users;
        }

        return (
            <button
                key={channel.id}
                onClick={() => {
                    onSelectChannel(channel.id);
                    onMobileMenuClose();
                }}
                onContextMenu={(e) => onContextMenu(e, channel)}
                className={`w-full flex items-center gap-2 px-4 py-2 text-left transition-colors ${isSelected
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground'
                    }`}
                title={
                    channel.type === 'dm'
                        ? 'Direct message'
                        : channel.persist_messages
                            ? "Messages persisted to DB"
                            : "Temporary messages only"
                }
            >
                <Icon className="h-4 w-4" />
                <div className="flex-1 flex items-center justify-between gap-2">
                    <span className="text-sm truncate flex-1">
                        {channel.type === 'dm' ? (
                            <span className="flex items-center gap-2">
                                <MessageSquare className="h-3 w-3" />
                                {channel.name}
                            </span>
                        ) : (
                            channel.name
                        )}
                    </span>
                    <div className="flex items-center gap-1">
                        {isSubscribedTo(channel.id) && (
                            <Volume2 className="h-3 w-3 text-green-500" />
                        )}
                        {unreadCount > 0 && (
                            <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                                {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                        )}
                        {channel.type !== 'dm' && (
                            channel.persist_messages ? (
                                <Database className="h-3 w-3 text-blue-400" />
                            ) : (
                                <Zap className="h-3 w-3 text-yellow-400" />
                            )
                        )}
                    </div>
                </div>
            </button>
        );
    };

    // Saved Messages item (fixed entry)
    const SavedMessagesItem = () => {
        const currentUserPubkey = getPublicKey();
        const savedMessagesId = `saved-messages-${currentUserPubkey}`;
        const isSelected = selectedChannel === savedMessagesId;
        const unreadCount = unreadCounts.get(savedMessagesId) || 0;

        return (
            <button
                onClick={() => {
                    // Select a special virtual channel ID for Saved Messages
                    onSelectChannel(savedMessagesId);
                    onMobileMenuClose();
                }}
                className={`w-full flex items-center gap-2 px-4 py-2 text-left transition-colors ${isSelected
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground'
                    }`}
                title="Your personal Saved Messages"
            >
                <MessageSquare className="h-4 w-4 text-green-500" />
                <div className="flex-1 flex items-center justify-between gap-2">
                    <span className="text-sm truncate flex-1">Saved Messages</span>
                    <div className="flex items-center gap-1">
                        {unreadCount > 0 && (
                            <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                                {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                        )}
                        <Database className="h-3 w-3 text-blue-400" />
                    </div>
                </div>
            </button>
        );
    };

    return (
        <div className="flex-1 overflow-y-auto">
            {/* Public Channels */}
            {publicChannels.length > 0 && (
                <div className="space-y-1">
                    <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar">
                        Public Channels
                    </div>
                    {publicChannels.map((channel) => (
                        <ChannelItem key={channel.id} channel={channel} />
                    ))}
                </div>
            )}

            {/* Private Channels */}
            {privateChannels.length > 0 && (
                <div className="space-y-1">
                    <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar">
                        Private Channels
                    </div>
                    {privateChannels.map((channel) => (
                        <ChannelItem key={channel.id} channel={channel} />
                    ))}
                </div>
            )}

            {/* Direct Messages */}
            {dmChannels.length > 0 && (
                <div className="space-y-1">
                    <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar">
                        Direct Messages
                    </div>
                    {dmChannels.map((channel) => (
                        <ChannelItem key={channel.id} channel={channel} />
                    ))}
                </div>
            )}

            {/* Saved Messages - only show for authenticated users */}
            {isAuthenticated && (
                <div className="space-y-1">
                    <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-sidebar">
                        Saved Messages
                    </div>
                    <SavedMessagesItem />
                    {/* Show any existing owner channels from database as well */}
                    {ownerChannels.map((channel) => (
                        <ChannelItem key={channel.id} channel={channel} />
                    ))}
                </div>
            )}

            {/* Empty State */}
            {channels.length === 0 && (
                <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
                    <MessageSquare className="h-12 w-12 mb-2 opacity-50" />
                    <p className="text-sm">No channels yet</p>
                </div>
            )}
        </div>
    );
}
