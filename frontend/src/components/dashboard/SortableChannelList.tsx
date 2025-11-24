import type { UserChannel } from "@/lib/api";
import { updateChannelSortOrder } from "@/lib/api";
import { getPublicKey } from "@/lib/crypto";
import {
    closestCenter,
    DndContext,
    DragOverlay,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    type DragEndEvent,
    type DragStartEvent
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Bookmark, Database, GripVertical, Hash, Lock, User, Volume2 } from "lucide-react";
import type { MouseEvent } from "react";
import { useCallback, useState } from 'react';

interface SortableChannelListProps {
    channels: UserChannel[];
    selectedChannel: string | null;
    onSelectChannel: (channelId: string) => void;
    onContextMenu: (e: MouseEvent, channel: UserChannel) => void;
    onMobileMenuClose: () => void;
    unreadCounts: Map<string, number>;
    isSubscribedTo: (channelId: string) => boolean;
    onChannelsReorder?: (channels: UserChannel[]) => void;
}

// Sortable channel item component
function SortableChannelItem({
    channel,
    isSelected,
    onSelectChannel,
    onContextMenu,
    onMobileMenuClose,
    unreadCount,
    isSubscribed,
}: {
    channel: UserChannel;
    isSelected: boolean;
    onSelectChannel: (channelId: string) => void;
    onContextMenu: (e: MouseEvent, channel: UserChannel) => void;
    onMobileMenuClose: () => void;
    unreadCount: number;
    isSubscribed: boolean;
}) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: channel.id });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    const handleClick = useCallback(() => {
        if (!isDragging) {
            onSelectChannel(channel.id);
            onMobileMenuClose();
        }
    }, [onSelectChannel, onMobileMenuClose, channel.id, isDragging]);

    const handleContextMenu = useCallback((e: MouseEvent) => {
        if (!isDragging) {
            onContextMenu(e, channel);
        }
    }, [onContextMenu, channel, isDragging]);

    return (
        <div
            ref={setNodeRef}
            style={style}
            className="group"
        >
            <div
                {...attributes}
                {...listeners}
                className="cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-50 transition-opacity duration-200 absolute inset-0 z-10"
                style={{ touchAction: 'none' }}
            />
            <button
                onClick={handleClick}
                onContextMenu={handleContextMenu}
                className={`w-full flex items-center gap-2 px-4 py-2 text-left transition-colors relative z-0 ${isSelected
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground'
                    }`}
                title={channel.description}
            >
                {/* Drag handle indicator */}
                <GripVertical className="h-4 w-4 text-muted-foreground flex-shrink-0" />

                {/* Channel icon based on type */}
                {channel.type === 'private_message' ? (
                    <User className="h-4 w-4 text-purple-500" />
                ) : channel.type === 'owner' ? (
                    <Bookmark className="h-4 w-4 text-green-500" />
                ) : channel.is_private ? (
                    <Lock className="h-4 w-4 text-amber-500" />
                ) : (
                    <Hash className="h-4 w-4 text-blue-500" />
                )}
                <div className="flex-1 flex items-center justify-between gap-2">
                    <span className="text-sm truncate flex-1">{channel.name}</span>
                    <div className="flex items-center gap-1">
                        {isSubscribed && (
                            <Volume2 className="h-3 w-3 text-green-500" />
                        )}
                        {unreadCount > 0 && (
                            <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                                {unreadCount > 99 ? '99+' : unreadCount}
                            </span>
                        )}
                        <Database className="h-3 w-3 text-blue-400" />
                    </div>
                </div>
            </button>
        </div>
    );
}

// Drag overlay for the item being dragged
function DragOverlayItem({ channel }: { channel: UserChannel | null }) {
    if (!channel) return null;

    return (
        <div
            className="w-full flex items-center gap-2 px-4 py-2 text-left bg-accent text-accent-foreground border border-accent-foreground/20 shadow-lg opacity-90"
        >
            {/* Drag handle indicator */}
            <GripVertical className="h-4 w-4 flex-shrink-0" />

            {/* Channel icon based on type */}
            {channel.type === 'private_message' ? (
                <User className="h-4 w-4 text-purple-500" />
            ) : channel.type === 'owner' ? (
                <Bookmark className="h-4 w-4 text-green-500" />
            ) : channel.is_private ? (
                <Lock className="h-4 w-4 text-amber-500" />
            ) : (
                <Hash className="h-4 w-4 text-blue-500" />
            )}
            <div className="flex-1 flex items-center justify-between gap-2">
                <span className="text-sm truncate flex-1">{channel.name}</span>
                <Database className="h-3 w-3 text-blue-400" />
            </div>
        </div>
    );
}

export default function SortableChannelList({
    channels,
    selectedChannel,
    onSelectChannel,
    onContextMenu,
    onMobileMenuClose,
    unreadCounts,
    isSubscribedTo,
    onChannelsReorder,
}: SortableChannelListProps) {
    const [isUpdating, setIsUpdating] = useState(false);
    const [activeChannel, setActiveChannel] = useState<UserChannel | null>(null);

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8, // 8px movement before drag starts
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );

    const handleDragStart = useCallback((event: DragStartEvent) => {
        const channel = channels.find(c => c.id === event.active.id);
        setActiveChannel(channel || null);
    }, [channels]);

    const handleDragEnd = useCallback(async (event: DragEndEvent) => {
        const { active, over } = event;

        if (!over) {
            setActiveChannel(null);
            return;
        }

        if (active.id !== over.id) {
            const oldIndex = channels.findIndex(channel => channel.id === active.id);
            const newIndex = channels.findIndex(channel => channel.id === over.id);

            if (oldIndex !== -1 && newIndex !== -1) {
                const newChannels = arrayMove(channels, oldIndex, newIndex);

                // Update sort order values
                const channelsWithNewOrder = newChannels.map((channel, index) => ({
                    ...channel,
                    sort_order: index + 1,
                }));

                // Call parent callback if provided
                onChannelsReorder?.(channelsWithNewOrder);

                // Update backend
                try {
                    setIsUpdating(true);
                    const pubkey = getPublicKey();
                    if (!pubkey) {
                        console.error('User public key not found');
                        return;
                    }

                    const sortData = channelsWithNewOrder.map(channel => ({
                        id: channel.id,
                        sort_order: channel.sort_order,
                    }));

                    await updateChannelSortOrder(pubkey, sortData);
                    console.log('Channel sort order updated successfully');
                } catch (error) {
                    console.error('Failed to update channel sort order:', error);
                    // Revert changes on error
                    onChannelsReorder?.(channels);
                } finally {
                    setIsUpdating(false);
                }
            }
        }

        setActiveChannel(null);
    }, [channels, onChannelsReorder]);

    return (
        <div className="relative">
            {isUpdating && (
                <div className="absolute top-0 left-0 right-0 bg-blue-500/10 text-blue-600 text-xs px-2 py-1 text-center z-10">
                    Updating order...
                </div>
            )}

            <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
            >
                <SortableContext
                    items={channels.map(c => c.id)}
                    strategy={verticalListSortingStrategy}
                >
                    <div className="flex-1 overflow-y-auto">
                        {channels.map((channel) => {
                            const isSelected = selectedChannel === channel.id;
                            const unreadCount = unreadCounts.get(channel.id) || 0;
                            const isSubscribed = isSubscribedTo(channel.id);

                            return (
                                <SortableChannelItem
                                    key={channel.id}
                                    channel={channel}
                                    isSelected={isSelected}
                                    onSelectChannel={onSelectChannel}
                                    onContextMenu={onContextMenu}
                                    onMobileMenuClose={onMobileMenuClose}
                                    unreadCount={unreadCount}
                                    isSubscribed={isSubscribed}
                                />
                            );
                        })}
                    </div>
                </SortableContext>

                <DragOverlay>
                    <DragOverlayItem channel={activeChannel} />
                </DragOverlay>
            </DndContext>
        </div>
    );
}
