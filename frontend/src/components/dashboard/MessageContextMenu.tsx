import type { Message } from "@/components/dashboard/types";
import { Edit, Trash2 } from "lucide-react";
import type { RefObject } from "react";

interface MessageContextMenuProps {
    contextMenu: { x: number; y: number; message: Message } | null;
    contextMenuRef: RefObject<HTMLDivElement | null>;
    nickname?: string | null;
    openEditMessageDialog: () => void;
    onDeleteMessage: (message: Message) => void;
}

export default function MessageContextMenu({
    contextMenu,
    contextMenuRef,
    nickname,
    openEditMessageDialog,
    onDeleteMessage
}: MessageContextMenuProps) {
    if (!contextMenu) return null;

    const canModify = contextMenu.message.nickname === nickname;

    return (
        <div
            ref={contextMenuRef}
            className="fixed z-50 w-48 rounded-md border border-border bg-popover shadow-lg py-1"
            style={{ top: contextMenu.y, left: contextMenu.x }}
        >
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
