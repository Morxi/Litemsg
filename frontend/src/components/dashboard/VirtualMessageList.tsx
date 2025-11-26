import React, { memo, useCallback, useRef, useEffect } from "react";
import { CheckCircle2, FileIcon, Hash, Loader2 } from "lucide-react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { ItemGroup } from "@/components/ui/item";
import { UserBadge } from "@/components/UserBadge";
import AttachmentItem from "@/components/dashboard/AttachmentItem";
import {
    collectAttachments,
    formatTime,
    parseAttachmentPayload,
    renderMessageContent
} from "@/components/dashboard/utils";
import { UserAvatar } from "@/components/UserAvatar";
import type { Message } from "@/components/dashboard/types";

interface VirtualMessageListProps {
    messages: Message[];
    virtualMessages: (Message | null)[];
    uploadingFiles: string[];
    selectedChannel?: string | null;
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>;
    onMessageContextMenu: (e: React.MouseEvent, message: Message) => void;
    onLoadMore?: () => Promise<void>;
    isLoadingMore?: boolean;
    hasMore?: boolean;
    autoScroll?: boolean;
    totalCount?: number; // 总消息数，用于正确设置滚动条
}

interface MessageItemProps {
    message: Message;
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>;
    onMessageContextMenu: (e: React.MouseEvent, message: Message) => void;
}

// 保持完整的消息组件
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
    virtualMessages,
    uploadingFiles,
    selectedChannel,
    userMetadataMap,
    onMessageContextMenu,
    onLoadMore,
    isLoadingMore = false,
    hasMore = false,
    autoScroll = true,
    totalCount
}: VirtualMessageListProps) {
    const virtuosoRef = useRef<VirtuosoHandle>(null);
    const lastScrollTopRef = useRef(0);

    // 处理滚动到顶部加载更多
    const handleStartReached = useCallback(async () => {
        if (isLoadingMore || !hasMore || !onLoadMore) return;

        try {
            console.log('[VirtualMessageList] Loading more messages...');
            // 保存当前滚动位置
            const currentScrollTop = virtuosoRef.current?.scrollTo?.() ?? 0;
            lastScrollTopRef.current = currentScrollTop;

            await onLoadMore();

            // 加载完成后，保持相对滚动位置
            setTimeout(() => {
                const newScrollHeight = virtuosoRef.current?.scrollContainer?.scrollHeight ?? 0;
                const heightDiff = newScrollHeight - (currentScrollTop + (virtuosoRef.current?.scrollContainer?.clientHeight ?? 0));
                virtuosoRef.current?.scrollTo({ top: heightDiff + 100 }); // 稍微向下偏移
            }, 100);
        } catch (error) {
            console.error('Failed to load more messages:', error);
        }
    }, [isLoadingMore, hasMore, onLoadMore]);

    // 滚动到底部的功能
    const scrollToBottom = useCallback(() => {
        const targetIndex = totalCount ? totalCount - 1 : virtualMessages.length - 1;
        virtuosoRef.current?.scrollToIndex({ index: targetIndex, behavior: 'smooth' });
    }, [virtualMessages.length, totalCount]);

    // 初始滚动到底部（只执行一次）
    const hasScrolledToBottomRef = useRef(false);
    useEffect(() => {
        if (virtualMessages.length > 0 && !hasScrolledToBottomRef.current && totalCount) {
            hasScrolledToBottomRef.current = true;
            // 等待组件完全挂载后滚动到最新消息
            setTimeout(() => {
                virtuosoRef.current?.scrollToIndex({ index: totalCount - 1, align: 'end' });
            }, 300);
        }
    }, [virtualMessages.length, totalCount]);

    if (!selectedChannel) {
        return renderPlaceholder("Select a channel from the left to start chatting.");
    }

    console.log(`[VirtualMessageList] Debug: virtualMessages.length=${virtualMessages.length}, totalCount=${totalCount}`);

    // 如果没有消息且不在加载中，显示占位符
    if (virtualMessages.length === 0 && !isLoadingMore) {
        console.log('[VirtualMessageList] No messages and not loading, showing placeholder');
        return renderPlaceholder("No messages yet. Start the conversation!");
    }

    // 如果虚拟消息数组为空但有总数，说明正在初始化
    if (virtualMessages.length === 0 && totalCount > 0) {
        console.log('[VirtualMessageList] Virtual array empty but totalCount > 0, showing loading');
        return (
            <div className="flex items-center justify-center h-full">
                <div className="text-muted-foreground">Loading messages...</div>
            </div>
        );
    }

    
    return (
        <div className="flex-1 flex flex-col h-full relative">
            {/* 顶部加载指示器 */}
            {isLoadingMore && (
                <div className="absolute top-0 left-0 right-0 z-10 bg-background/95 backdrop-blur-sm border-b">
                    <LoadingIndicator />
                </div>
            )}

            {/* 虚拟列表 */}
            <Virtuoso
                ref={virtuosoRef}
                data={virtualMessages}
                overscan={20}
                itemContent={(index, message) => {
                    // 调试日志
                    console.log(`[Virtuoso] Rendering item ${index}:`, message ? 'has message' : 'placeholder');

                    // 如果是占位符，显示加载提示
                    if (!message) {
                        return (
                            <div className="flex items-center justify-center p-4 border-b border-dashed border-muted/30 min-h-[80px]">
                                <div className="text-muted-foreground text-sm animate-pulse">
                                    Loading older messages...
                                </div>
                            </div>
                        );
                    }

                    return (
                        <MessageItem
                            message={message}
                            userMetadataMap={userMetadataMap}
                            onMessageContextMenu={onMessageContextMenu}
                        />
                    );
                }}
                followOutput={autoScroll ? "auto" : false}
                initialTopMostItemIndex={virtualMessages.length - 1}
                startReached={handleStartReached}
                components={{
                    Header: () => (
                        // 为顶部加载指示器预留空间
                        isLoadingMore ? <div style={{ height: '60px' }} /> : null
                    ),
                }}
                style={{ height: '100%' }}
            />

            {/* 底部上传文件指示器 */}
            {uploadingFiles.length > 0 && (
                <div className="space-y-2 p-4 border-t bg-background">
                    {uploadingFiles.map((fileName) => (
                        <div key={fileName} className="flex items-center gap-2 text-muted-foreground text-sm">
                            <FileIcon className="h-4 w-4 animate-pulse" />
                            <span>Uploading {fileName}...</span>
                        </div>
                    ))}
                </div>
            )}

            {/* 滚动到底部按钮 */}
            <div className="absolute bottom-20 right-4 z-10">
                <button
                    onClick={scrollToBottom}
                    className="bg-primary text-primary-foreground px-3 py-1.5 rounded-full shadow-lg text-sm hover:bg-primary/90 transition-colors flex items-center gap-1"
                >
                    ↓ Latest
                </button>
            </div>
        </div>
    );
}

const MemoizedVirtualMessageList = memo(VirtualMessageList);
export default MemoizedVirtualMessageList;