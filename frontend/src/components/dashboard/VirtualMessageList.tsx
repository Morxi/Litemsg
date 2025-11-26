import AttachmentItem from "@/components/dashboard/AttachmentItem";
import type { Message } from "@/components/dashboard/types";
import {
    collectAttachments,
    formatTime,
    parseAttachmentPayload,
    renderMessageContent
} from "@/components/dashboard/utils";
import { ItemGroup } from "@/components/ui/item";
import { UserAvatar } from "@/components/UserAvatar";
import { UserBadge } from "@/components/UserBadge";
import { CheckCircle2, FileIcon, Hash, Loader2, ArrowDown } from "lucide-react";
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { logger } from "@/lib/logger";

interface VirtualMessageListProps {
    messages: Message[];
    uploadingFiles: string[];
    selectedChannel?: string | null;
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>;
    onMessageContextMenu: (e: React.MouseEvent, message: Message) => void;
    onLoadMore?: () => Promise<void>;
    isLoadingMore?: boolean;
    hasMore?: boolean;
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
  }: VirtualMessageListProps) {
    const virtuosoRef = useRef<VirtuosoHandle>(null);
    const [isAutoScrollEnabled, setIsAutoScrollEnabled] = useState(true);
    const [showGoToBottom, setShowGoToBottom] = useState(false);
    const [showLoadMore, setShowLoadMore] = useState(false);
    const lastMessageCountRef = useRef(messages.length);
  const loadingMoreRef = useRef(false);

  // 正确记录当前滚动位置的函数
  const getCurrentScrollPosition = useCallback(() => {
    const virtuoso = virtuosoRef.current;
    if (!virtuoso) return 0;

    // 使用 DOM 查询获取滚动容器
    const scrollContainer = document.querySelector('[data-virtuoso-scroller="true"]') as HTMLElement;
    if (scrollContainer && typeof scrollContainer.scrollTop === 'number') {
      return scrollContainer.scrollTop;
    }

    // 备用方案：查询任何可滚动的容器
    const anyScrollable = document.querySelector('[style*="overflow"]') as HTMLElement;
    if (anyScrollable && 'scrollTop' in anyScrollable) {
      return anyScrollable.scrollTop || 0;
    }

    return 0;
  }, []);

  // 自动滚动到底部的逻辑 - 只在实时新消息时滚动，不在加载历史消息时滚动
    useEffect(() => {
        if (!selectedChannel || loadingMoreRef.current) return;

        const currentMessages = messages;
        const previousCount = lastMessageCountRef.current;
        const newMessageCount = currentMessages.length - previousCount;

        // 只有在收到少量新消息（实时消息）时才自动滚动
        // 加载大量历史消息时不要滚动
        if (newMessageCount > 0 && newMessageCount <= 5 && isAutoScrollEnabled && !isLoadingMore) {
            // 延迟一点时间确保DOM更新
            setTimeout(() => {
                virtuosoRef.current?.scrollToIndex({
                    index: "LAST",
                    behavior: "smooth",
                    align: "end"
                });
            }, 100);
        }

        lastMessageCountRef.current = currentMessages.length;
    }, [messages, selectedChannel, isAutoScrollEnabled, isLoadingMore]);

    // 处理加载更多历史消息，保持滚动位置
    const handleLoadMore = useCallback(async () => {
        if (!onLoadMore || isLoadingMore || !hasMore || loadingMoreRef.current) return;

        try {
            loadingMoreRef.current = true;

            // 记录当前滚动位置和容器高度
            const currentScrollTop = getCurrentScrollPosition();
            const scrollContainer = document.querySelector('[data-virtuoso-scroller="true"]') as HTMLElement;
            const currentHeight = scrollContainer?.scrollHeight || 0;

            logger.log(`[VirtualMessageList] Loading more - current position: ${currentScrollTop}, height: ${currentHeight}`);

            await onLoadMore();

            // 等待 DOM 更新后计算高度差并恢复位置
            setTimeout(() => {
                const newScrollContainer = document.querySelector('[data-virtuoso-scroller="true"]') as HTMLElement;
                const newHeight = newScrollContainer?.scrollHeight || 0;
                const heightDiff = newHeight - currentHeight;

                logger.log(`[VirtualMessageList] Height difference: ${heightDiff}, old: ${currentHeight}, new: ${newHeight}`);

                if (heightDiff > 0) {
                    // 恢复相对滚动位置，加上高度差
                    const newScrollTop = currentScrollTop + heightDiff + 50; // 加一点偏移
                    virtuosoRef.current?.scrollTo({ top: newScrollTop });

                    logger.log(`[VirtualMessageList] Restored scroll position to: ${newScrollTop}`);
                }
                loadingMoreRef.current = false;
            }, 50);

        } catch (error) {
            console.error("Failed to load more messages:", error);
            loadingMoreRef.current = false;
        }
    }, [onLoadMore, isLoadingMore, hasMore, getCurrentScrollPosition]);

    // 处理滚动事件，检测用户是否手动滚动
    const handleScroll = useCallback((atBottom: boolean) => {
        // 当用户滚动到底部时，启用自动滚动并隐藏按钮
        if (atBottom) {
            setIsAutoScrollEnabled(true);
            setShowGoToBottom(false);
        } else {
            // 用户不在底部时，显示按钮（如果有消息）
            if (messages.length > 0) {
                setShowGoToBottom(true);
            }
        }
    }, [messages.length]);

    // 滚动到底部的功能
    const scrollToBottom = useCallback(() => {
        virtuosoRef.current?.scrollToIndex({
            index: "LAST",
            behavior: "smooth",
            align: "end"
        });
        // 滚动到底部后，启用自动滚动并隐藏按钮
        setIsAutoScrollEnabled(true);
        setShowGoToBottom(false);
    }, []);

    // 当有新消息且用户不在底部时，显示 "Go to bottom" 按钮
    useEffect(() => {
        if (loadingMoreRef.current) return;

        const currentMessages = messages;
        const previousCount = lastMessageCountRef.current;
        const newMessageCount = currentMessages.length - previousCount;

        // 如果有新消息且用户不在底部，显示按钮
        if (newMessageCount > 0 && showGoToBottom === false) {
            setShowGoToBottom(true);
        }

        lastMessageCountRef.current = currentMessages.length;
    }, [messages, showGoToBottom]);

    if (!selectedChannel) {
        return renderPlaceholder("Select a channel from the left to start chatting.");
    }

    if (messages.length === 0 && !isLoadingMore) {
        return renderPlaceholder("No messages yet. Start the conversation!");
    }

    return (
        <div className="flex-1 flex flex-col h-full relative">
            {/* 顶部加载指示器 - 只在到达顶部时显示 */}
            {showLoadMore && (
                <div
                    className="flex-shrink-0 bg-background/95 backdrop-blur-sm border-b cursor-pointer hover:bg-muted/50 transition-colors select-none"
                    onClick={handleLoadMore}
                >
                    <div className="flex items-center justify-center p-3">
                        {isLoadingMore ? (
                            <LoadingIndicator />
                        ) : (
                            <div className="text-sm text-muted-foreground flex items-center gap-2">
                                <span>↑</span>
                                <span>Load more messages</span>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* 虚拟列表 */}
            <div className="flex-1 overflow-y-auto">
                <Virtuoso
                    ref={virtuosoRef}
                    data={messages}
                    atBottomStateChange={handleScroll}
                    rangeChanged={({ startIndex }) => {
                        // 当滚动到顶部时显示加载按钮
                        setShowLoadMore(startIndex <= 2 && hasMore && !isLoadingMore);
                    }}
                    overscan={2}
                    computeItemKey={(_, message) => message.id || `${message.timestamp}_${message.natsSequence}`}
                    itemContent={(_index, message) => (
                        <MessageItem
                            message={message as Message}
                            userMetadataMap={userMetadataMap}
                            onMessageContextMenu={onMessageContextMenu}
                        />
                    )}
                    followOutput={false} // 完全禁用自动跟随，手动控制滚动
                    initialTopMostItemIndex={messages.length > 0 ? messages.length - 1 : 0}
                    style={{ height: '100%' }}
                />
            </div>

            {/* Go to Bottom 按钮 */}
            {showGoToBottom && (
                <div className="absolute bottom-4 right-4 z-10">
                    <button
                        onClick={scrollToBottom}
                        className="bg-primary text-primary-foreground rounded-full p-3 shadow-lg hover:bg-primary/90 transition-all duration-200 hover:scale-105 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                        title="Go to bottom"
                    >
                        <ArrowDown className="h-5 w-5" />
                    </button>
                </div>
            )}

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