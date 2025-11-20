import React, { useEffect, useRef } from "react";
import { CheckCircle2, FileIcon, Hash } from "lucide-react";
import { ItemGroup } from "@/components/ui/item";
import { UserBadge } from "@/components/UserBadge";
import type { Channel } from "@/hooks/useNatsClient";
import { getAvatarColor, formatTime } from "@/components/dashboard/utils";
import AttachmentItem from "@/components/dashboard/AttachmentItem";

interface Message {
    id: string;
    channel: string;
    nickname: string;
    content: string;
    timestamp: string;
    pubkey?: string;
    edited?: boolean;
}

interface AttachmentMeta {
    id?: string;
    filename?: string;
    originalName?: string;
    mimeType?: string;
    size?: number;
    url?: string;
}

interface AttachmentPayload {
    type?: string;
    text?: string;
    attachment?: AttachmentMeta;
    attachments?: AttachmentMeta[];
}

interface MessageListProps {
    messages: Message[];
    uploadingFiles: string[];
    selectedChannel?: string | null;
    selectedChannelInfo?: Channel | null;
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string; id?: string }>;
    onMessageContextMenu: (e: React.MouseEvent, message: Message) => void;
    parseAttachmentPayload: (content: string) => AttachmentPayload | null;
    collectAttachments: (payload: AttachmentPayload | null) => AttachmentMeta[];
    renderMessageContent: (content: string) => React.ReactNode;
    formatTime: (timestamp: string) => string;
}

export default function MessageList({
    messages,
    uploadingFiles,
    selectedChannel,
    selectedChannelInfo,
    userMetadataMap,
    onMessageContextMenu,
    parseAttachmentPayload,
    collectAttachments,
    renderMessageContent,
    formatTime
}: MessageListProps) {
    const messagesEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!selectedChannel) return;
        const currentMessages = messages;
        if (currentMessages && currentMessages.length > 0) {
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages, selectedChannel]);

    if (!selectedChannel) {
        return (
            <div className="flex items-center justify-center h-full">
                <div className="text-center text-muted-foreground">
                    <Hash className="h-12 w-12 mx-auto mb-2 opacity-50" />
                    <p>Select a channel from the left to start chatting.</p>
                </div>
            </div>
        );
    }

    if (messages.length === 0) {
        return (
            <div className="flex items-center justify-center h-full">
                <div className="text-center text-muted-foreground">
                    <Hash className="h-12 w-12 mx-auto mb-2 opacity-50" />
                    <p>No messages yet. Start the conversation!</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((message) => {
                const msgPubkey = message.pubkey;
                const userMeta = msgPubkey ? userMetadataMap.get(msgPubkey) : null;
                const isUserAdmin = userMeta?.is_admin || false;
                const attachmentPayload = parseAttachmentPayload(message.content);
                const attachments = collectAttachments(attachmentPayload);
                const hasAttachmentCards = attachmentPayload?.type === "attachment" && attachments.length > 0;

                return (
                    <div
                        key={message.id}
                        className="flex items-start gap-3 group"
                        onContextMenu={(e) => onMessageContextMenu(e, message)}
                    >
                        <div className={`w-10 h-10 rounded-full ${getAvatarColor(message.nickname)} flex items-center justify-center text-white font-semibold text-sm flex-shrink-0 relative`}>
                            {message.nickname.charAt(0).toUpperCase()}
                            {msgPubkey && (
                                <div className="absolute -bottom-1 -right-1 bg-background rounded-full p-0.5">
                                    <CheckCircle2 className="h-3 w-3 text-green-500 fill-green-500/20" />
                                </div>
                            )}
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-2 mb-1 relative">
                                <span className="text-foreground font-semibold text-sm flex items-center gap-1">
                                    {message.nickname}
                                    <UserBadge isAdmin={isUserAdmin} isVerified={!!msgPubkey} verifiedVariant="shield" />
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
            })}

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
