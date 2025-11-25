import React, { useEffect, useRef, useCallback, useState, memo } from "react";
import { CheckCircle2, FileIcon, Hash, Loader2 } from "lucide-react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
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

interface VirtualMessageListProps {
    messages: Message[];
    uploadingFiles: string[];
    selectedChannel?: string | null;
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>;
    onMessageContextMenu: (e: React.MouseEvent, message: Message) => void;
    onLoadMore?: () => Promise<void>;
    isLoadingMore?: boolean;
    hasMore?: boolean;
    autoScroll?: boolean;
    channelType?: string;
}

interface MessageItemProps {
    message: Message;
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>;
    onMessageContextMenu: (e: React.MouseEvent, message: Message) => void;
}

// 提取单条消息组件以优化性能
const MessageItem = memo(({ message, userMetadataMap, onMessageContextMenu }: MessageItemProps) => {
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
            className="flex items-start gap-3 group px-4 py-2 hover:bg-muted/30 transition-colors"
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
});

MessageItem.displayName = "MessageItem";

const LoadingIndicator = memo(() => (
    <div className="flex items-center justify-center p-4">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <span className="ml-2 text-sm text-muted-foreground">Loading more messages...</span>
    </div>
));

LoadingIndicator.displayName = "LoadingIndicator";

const renderPlaceholder = (message: string) => (
    <div className="flex items-center justify-center h-full">
        <div className="text-center text-muted-foreground">
            <Hash className="h-12 w-12 mx-auto mb-2 opacity-50" />
            <p>{message}</p>
        </div>
    </div>
);

function VirtualMessageList({
    messages,
    uploadingFiles,
    selectedChannel,
    userMetadataMap,
    onMessageContextMenu,
    onLoadMore,
    isLoadingMore = false,
    hasMore = false,
    autoScroll = true,
    channelType
}: VirtualMessageListProps) {
    const virtuosoRef = useRef<VirtuosoHandle>(null);
    const [isAutoScrollEnabled, setIsAutoScrollEnabled] = useState(true);
    const lastMessageCountRef = useRef(messages.length);

    // 添加消息调试信息
    useEffect(() => {
        if (messages.length > 0) {
            console.log(`[VirtualMessageList] Messages for ${selectedChannel}:`, {
                totalCount: messages.length,
                oldestTimestamp: messages[0]?.timestamp,
                newestTimestamp: messages[messages.length - 1]?.timestamp,
                oldestId: messages[0]?.id,
                newestId: messages[messages.length - 1]?.id,
                firstMessageContent: messages[0]?.content?.slice(0, 50),
                lastMessageContent: messages[messages.length - 1]?.content?.slice(0, 50)
            });
        }
    }, [messages, selectedChannel]);

    // 自动滚动到底部的逻辑
    useEffect(() => {
        if (!selectedChannel) return;

        const currentMessages = messages;
        const previousCount = lastMessageCountRef.current;

        // 新消息到达且启用了自动滚动
        if (currentMessages && currentMessages.length > previousCount && isAutoScrollEnabled) {
            // 延迟一点时间确保DOM更新
            setTimeout(() => {
                virtuosoRef.current?.scrollToIndex({
                    index: "LAST",
                    behavior: "auto",
                    align: "end"
                });
            }, 100);
        }

        lastMessageCountRef.current = currentMessages.length;
    }, [messages, selectedChannel, isAutoScrollEnabled]);

    // 处理加载更多历史消息
    const handleLoadMore = useCallback(async () => {
        if (!onLoadMore || isLoadingMore || !hasMore) return;

        try {
            await onLoadMore();
        } catch (error) {
            console.error("Failed to load more messages:", error);
        }
    }, [onLoadMore, isLoadingMore, hasMore]);

    // 处理滚动事件，检测用户是否手动滚动
    const handleScroll = useCallback((atBottom: boolean) => {
        // 当用户滚动到底部时，启用自动滚动
        if (atBottom) {
            setIsAutoScrollEnabled(true);
        }
    }, []);

    if (!selectedChannel) {
        return renderPlaceholder("Select a channel from the left to start chatting.");
    }

    if (messages.length === 0 && !isLoadingMore) {
        return renderPlaceholder("No messages yet. Start the conversation!");
    }

    return (
        <div className="flex-1 flex flex-col h-full">
            {/* 顶部加载指示器 */}
            {(hasMore || isLoadingMore) && <LoadingIndicator />}

            {/* 虚拟列表 */}
            <div className="flex-1 overflow-y-auto">
                <Virtuoso
                    ref={virtuosoRef}
                    data={messages}
                    endReached={handleLoadMore}
                    atBottomStateChange={handleScroll}
                    overscan={20} // 预渲染额外的项目
                    itemContent={(_index, message) => (
                        <MessageItem
                            message={message as Message}
                            userMetadataMap={userMetadataMap}
                            onMessageContextMenu={onMessageContextMenu}
                        />
                    )}
                    followOutput={autoScroll ? "auto" : false}
                    initialTopMostItemIndex={messages.length > 0 ? messages.length - 1 : 0}
                    style={{ height: '100%' }}
                />
            </div>

            {/* 底部上传文件指示器 */}
            {uploadingFiles.length > 0 && (
                <div className="space-y-2 p-4 border-t">
                    {uploadingFiles.map((fileName) => (
                        <div key={fileName} className="flex items-center gap-2 text-muted-foreground text-sm">
                            <FileIcon className="h-4 w-4 animate-pulse" />
                            <span>Uploading {fileName}...</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

const MemoizedVirtualMessageList = memo(VirtualMessageList);
export default MemoizedVirtualMessageList;