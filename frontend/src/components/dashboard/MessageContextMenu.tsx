import type { Message } from "@/components/dashboard/types";
import { useGlobalNatsClient } from '@/hooks/useGlobalNatsClient';
import { logger } from '@/lib/logger';
import { pb } from '@/lib/pocketbase';
import { Bookmark, Edit, Trash2 } from "lucide-react";
import type { RefObject } from "react";
import React from "react";
import { toast } from 'sonner';

interface MessageContextMenuProps {
    contextMenu: { x: number; y: number; message: Message } | null;
    contextMenuRef: RefObject<HTMLDivElement | null>;
    nickname?: string | null;
    openEditMessageDialog: () => void;
    onDeleteMessage: (message: Message) => void;
    selectedChannelName?: string;
}

export default function MessageContextMenu({
    contextMenu,
    contextMenuRef,
    nickname,
    openEditMessageDialog,
    onDeleteMessage,
    selectedChannelName = "Unknown Channel"
}: MessageContextMenuProps) {
    if (!contextMenu) return null;

    const canModify = contextMenu.message.nickname === nickname;
    const [isSaving, setIsSaving] = React.useState(false);
    const { saveMessageToChannel } = useGlobalNatsClient({ pocketbase: pb });

    const handleSaveToSavedMessages = async () => {
        try {
            setIsSaving(true);

            const savedMessage = await saveMessageToChannel(
                contextMenu.message.content,
                contextMenu.message.messageType || 'text',
                undefined, // title (will be auto-generated)
                'favorite', // category
                undefined, // tags
                undefined, // folder
                {
                    originalMessageId: contextMenu.message.id,
                    originalChannelName: selectedChannelName,
                    originalSender: contextMenu.message.nickname,
                    originalSenderPubkey: contextMenu.message.pubkey,
                    originalTimestamp: contextMenu.message.timestamp,
                    source: 'context_menu_save'
                } // sourceInfo
            );

            logger.info('Message saved to Saved Messages:', savedMessage);
            toast.success('Message saved to Saved Messages!');

        } catch (error) {
            logger.error('Failed to save message to Saved Messages:', error);
            if (error instanceof Error) {
                toast.error('Failed to save message, Maybe Network or Permission Error');
            }
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div
            ref={contextMenuRef}
            className="fixed z-50 w-56 rounded-md border border-border bg-popover shadow-lg py-1"
            style={{ top: contextMenu.y, left: contextMenu.x }}
        >
            {/* Save to Saved Messages - available for all messages */}
            <button
                onClick={handleSaveToSavedMessages}
                disabled={isSaving}
                className="flex w-full items-center px-4 py-2 text-sm text-popover-foreground hover:bg-accent hover:text-accent-foreground cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
                <Bookmark className="mr-2 h-4 w-4" />
                {isSaving ? 'Saving...' : 'Save to Saved Messages'}
            </button>

            <div className="h-px bg-border my-1" />

            {/* Edit and Delete - only for own messages */}
            <button
                onClick={() => {
                    if (canModify) {
                        openEditMessageDialog();
                    }
                }}
                disabled={!canModify}
                className={`flex w-full items-center px-4 py-2 text-sm ${canModify
                    ? "text-popover-foreground hover:bg-accent hover:text-accent-foreground cursor-pointer"
                    : "text-muted-foreground cursor-not-allowed opacity-50"
                    }`}
            >
                <Edit className="mr-2 h-4 w-4" />
                Edit Message
            </button>
            <button
                onClick={() => {
                    if (canModify) {
                        onDeleteMessage(contextMenu.message);
                    }
                }}
                disabled={!canModify}
                className={`flex w-full items-center px-4 py-2 text-sm ${canModify
                    ? "text-destructive hover:bg-destructive/10 cursor-pointer"
                    : "text-muted-foreground cursor-not-allowed opacity-50"
                    }`}
            >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete Message
            </button>
        </div>
    );
}
