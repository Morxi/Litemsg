import React, { useEffect, useRef, memo } from "react";
import { CheckCircle2, FileIcon, Hash } from "lucide-react";
import { ItemGroup } from "@/components/ui/item";
import { UserBadge } from "@/components/UserBadge";
import AttachmentItem from "@/components/dashboard/AttachmentItem";
import {
    collectAttachments,
    parseAttachmentPayload,
    renderMessageContent,
    formatTime
} from "@/components/dashboard/utils";
import { UserAvatar } from "@/components/UserAvatar";
import type { Message } from "@/components/dashboard/types";

interface MessageListProps {
    messages: Message[];
    uploadingFiles: string[];
    selectedChannel?: string | null;
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>;
    onMessageContextMenu: (e: React.MouseEvent, message: Message) => void;
}

const renderPlaceholder = (message: string) => (
    <div className="flex items-center justify-center h-full">
        <div className="text-center text-muted-foreground">
            <Hash className="h-12 w-12 mx-auto mb-2 opacity-50" />
            <p>{message}</p>
        </div>
    </div>
);

function MessageList({
    messages,
    uploadingFiles,
    selectedChannel,
    userMetadataMap,
    onMessageContextMenu
}: MessageListProps) {
    const messagesEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!selectedChannel) return;
        const currentMessages = messages;
        if (currentMessages && currentMessages.length > 0) {
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages, selectedChannel]);

    return (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {!selectedChannel ? (
                renderPlaceholder("Select a channel from the left to start chatting.")
            ) : messages.length === 0 ? (
                renderPlaceholder("No messages yet. Start the conversation!")
            ) : (
                messages.map((message) => {
                    const msgPubkey = message.pubkey;
                    const userMeta = msgPubkey ? userMetadataMap.get(msgPubkey) : null;
                    const isUserAdmin = userMeta?.is_admin || false;
                    const isUserDeleted = msgPubkey && userMeta?.id === null;
                    const displayName = isUserDeleted ? "[removed account]" : message.nickname;
                    const attachmentPayload = parseAttachmentPayload(message.content);
                    const attachments = collectAttachments(attachmentPayload);
                    const hasAttachmentCards = attachmentPayload?.type === "attachment" && attachments.length > 0;

                    return (
                        <div
                            key={message.id}
                            className="flex items-start gap-3 group"
                            onContextMenu={(e) => onMessageContextMenu(e, message)}
                        >
                            <UserAvatar name={displayName} src={userMeta?.avatar ?? null}>
                                {msgPubkey && !isUserDeleted && (
                                    <div className="absolute -bottom-1 -right-1 bg-background rounded-full p-0.5">
                                        <CheckCircle2 className="h-3 w-3 text-green-500 fill-green-500/20" />
                                    </div>
                                )}
                            </UserAvatar>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-baseline gap-2 mb-1 relative">
                                    <span className="text-foreground font-semibold text-sm flex items-center gap-1">
                                        {displayName}
                                        {!isUserDeleted && <UserBadge isAdmin={isUserAdmin} isVerified={!!msgPubkey} verifiedVariant="shield" />}
                                    </span>

                                    <span className="text-muted-foreground text-xs group-hover:hidden">
                                        {formatTime(message.timestamp)}
                                    </span>

                                    <span className="hidden group-hover:flex items-center gap-2 text-xs text-muted-foreground">
                                        {userMeta?.id && (
                                            <span className="font-mono opacity-75">UID: {userMeta.id}</span>
                                        )}
                                        <span>{new Date(message.timestamp).toLocaleString()}</span>
                                    </span>

                                    {message.edited && (
                                        <span className="text-xs text-muted-foreground">(edited)</span>
                                    )}
                                </div>
                                <div className="text-foreground text-sm break-words space-y-2">
                                    {hasAttachmentCards ? (
                                        <>
                                            {attachmentPayload?.text && (
                                                <div>{renderMessageContent(attachmentPayload.text)}</div>
                                            )}
                                            <ItemGroup className="gap-3">
                                                {attachments.map((attachment, index) => (
                                                    <AttachmentItem
                                                        key={attachment.id ?? attachment.filename ?? index}
                                                        attachment={attachment}
                                                    />
                                                ))}
                                            </ItemGroup>
                                        </>
                                    ) : (
                                        renderMessageContent(message.content)
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })
            )}

            {uploadingFiles.length > 0 && (
                <div className="space-y-2">
                    {uploadingFiles.map((fileName) => (
                        <div key={fileName} className="flex items-center gap-2 text-muted-foreground text-sm">
                            <FileIcon className="h-4 w-4 animate-pulse" />
                            <span>Uploading {fileName}...</span>
                        </div>
                    ))}
                </div>
            )}
            <div ref={messagesEndRef} />
        </div>
    );
}

const MemoizedMessageList = memo(MessageList);
export default MemoizedMessageList;
