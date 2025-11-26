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
import { logger } from "@/lib/logger";
import { ArrowDown, CheckCircle2, FileIcon, Hash, Loader2 } from "lucide-react";
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";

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

    // 追踪频道首次加载状态，避免自动滚动到底部
    const [currentChannelFirstLoad, setCurrentChannelFirstLoad] = useState(true);
    const previousChannelRef = useRef(selectedChannel);
    const firstLoadRef = useRef(true); // 追踪真正的首次加载

    // 追踪滚动状态，用于判断是否显示 "Go to bottom" 按钮

    // 获取当前滚动状态和距离底部的距离
    const getScrollState = useCallback(() => {
    const scrollContainer = document.querySelector('[data-virtuoso-scroller="true"]') as HTMLElement;
        if (!scrollContainer) return { isAtBottom: true, distanceFromBottom: 0 };

        const scrollTop = scrollContainer.scrollTop || 0;
        const scrollHeight = scrollContainer.scrollHeight || 0;
        const clientHeight = scrollContainer.clientHeight || 0;

        // 计算距离底部的距离
        const distanceFromBottom = Math.max(0, scrollHeight - (scrollTop + clientHeight));
        const isAtBottom = distanceFromBottom <= 20; // 20px 容差

        return { isAtBottom, distanceFromBottom, scrollTop, scrollHeight, clientHeight };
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

            // 记录当前滚动状态
            const { distanceFromBottom, scrollTop } = getScrollState();
            const scrollContainer = document.querySelector('[data-virtuoso-scroller="true"]') as HTMLElement;
            const currentHeight = scrollContainer?.scrollHeight || 0;

            logger.log(`[VirtualMessageList] Loading more - distance from bottom: ${distanceFromBottom}px, height: ${currentHeight}`);

            await onLoadMore();

            // 等待 DOM 更新后计算高度差并恢复位置
            setTimeout(() => {
                const scrollContainer = document.querySelector('[data-virtuoso-scroller="true"]') as HTMLElement;
                const newHeight = scrollContainer?.scrollHeight || 0;
                const heightDiff = newHeight - currentHeight;

                logger.log(`[VirtualMessageList] Height difference: ${heightDiff}, old: ${currentHeight}, new: ${newHeight}`);

                if (heightDiff > 0) {
                    // 恢复相对滚动位置，加上高度差
                    // 减少偏移量，让用户看到新加载的消息
                    const newScrollTop = (scrollTop || 0) + heightDiff + 20; // 减少偏移量
                    virtuosoRef.current?.scrollTo({ top: newScrollTop });

                    logger.log(`[VirtualMessageList] Restored scroll position to: ${newScrollTop}`);

                    // 加载历史消息后，禁用自动滚动，让用户决定
                    setIsAutoScrollEnabled(false);
                }
                loadingMoreRef.current = false;
            }, 50);
        } catch (error) {
            console.error("Failed to load more messages:", error);
        } finally {
            loadingMoreRef.current = false;
        }
    }, [onLoadMore, isLoadingMore, hasMore, getScrollState]);

    // 处理滚动事件，检测用户是否手动滚动
    const handleScroll = useCallback((atBottom: boolean) => {
        const { isAtBottom } = getScrollState();

        // 当用户滚动到底部时，启用自动滚动并隐藏按钮
        if (atBottom || isAtBottom) {
            setIsAutoScrollEnabled(true);
            setShowGoToBottom(false);
        } else {
            // 用户不在底部时，禁用自动滚动
            setIsAutoScrollEnabled(false);
        }
    }, [getScrollState]);

    // 滚动到底部的功能
    const scrollToBottom = useCallback(() => {
        virtuosoRef.current?.scrollToIndex({
            index: "LAST",
            behavior: "smooth",
            align: "end"
        });

        // 滚动完成后，立即禁用自动滚动，让用户可以自由滚动
        // 延迟一点时间确保滚动动画完成
        setTimeout(() => {
            setIsAutoScrollEnabled(false);
            setShowGoToBottom(false);
        }, 500);
    }, []);

    // 根据距离底部的距离控制按钮显示
    useEffect(() => {
        if (loadingMoreRef.current || messages.length === 0 || currentChannelFirstLoad) {
            setShowGoToBottom(false);
            return;
        }

        // 获取当前滚动状态
        const { distanceFromBottom, clientHeight } = getScrollState();

        // 当距离底部超过 1.5 个屏幕高度时显示按钮
        const threshold = Math.max(300, (clientHeight || 600) * 1.5);

        setShowGoToBottom(distanceFromBottom > threshold);
    }, [messages, currentChannelFirstLoad, getScrollState]);

    // 处理频道切换逻辑
    useEffect(() => {
        if (previousChannelRef.current !== selectedChannel) {
            // 频道切换时，重置状态
            setCurrentChannelFirstLoad(true);
            setIsAutoScrollEnabled(false); // 频道切换时启用一次自动滚动
            setShowGoToBottom(true);
            previousChannelRef.current = selectedChannel;

            // 短暂延迟后标记为非首次加载
            const timer = setTimeout(() => {
                setCurrentChannelFirstLoad(false);
            }, 1000);

            return () => clearTimeout(timer);
        }
        return;
    }, [selectedChannel]);

    // 监听 Virtuoso 滚动事件来实时更新按钮显示
    useEffect(() => {
        if (messages.length === 0 || currentChannelFirstLoad) return;

        const checkScrollPosition = () => {
            const { distanceFromBottom, clientHeight } = getScrollState();
            const threshold = Math.max(300, (clientHeight || 600) * 1.5);

            setShowGoToBottom(distanceFromBottom > threshold);
        };

        // 使用 requestAnimationFrame 来优化性能
        let rafId: number;
        const handleScroll = () => {
            if (rafId) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(checkScrollPosition);
        };

        // 监听 Virtuoso 的滚动容器
        const scrollContainer = document.querySelector('[data-virtuoso-scroller="true"]');
        if (scrollContainer) {
            scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
        }

        return () => {
            if (rafId) cancelAnimationFrame(rafId);
            if (scrollContainer) {
                scrollContainer.removeEventListener('scroll', handleScroll);
            }
        };
    }, [messages.length, currentChannelFirstLoad, getScrollState]);

    // 组件挂载后，标记已非首次加载
    useEffect(() => {
        const timer = setTimeout(() => {
            firstLoadRef.current = false;
        }, 500);
        return () => clearTimeout(timer);
    }, []);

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
                    overscan={3} // 增加 overscan 以改善滚动体验
                    computeItemKey={(_, message) => message.id || `${message.timestamp}_${message.natsSequence}`}
                    itemContent={(_index, message) => (
                        <MessageItem
                            message={message as Message}
                            userMetadataMap={userMetadataMap}
                            onMessageContextMenu={onMessageContextMenu}
                        />
                    )}
                    followOutput={false} // 完全禁用自动跟随，手动控制滚动
                    initialTopMostItemIndex={firstLoadRef.current ? (messages.length > 0 ? messages.length - 1 : 0) : 0}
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