import { useState, useCallback, useRef } from "react";
import type { Message } from "@/components/dashboard/types";

interface UseMessageLoaderProps {
    initialMessages: Message[];
    onLoadMore?: (offset: number, limit: number) => Promise<Message[]>;
    pageSize?: number;
}

interface UseMessageLoaderReturn {
    messages: Message[];
    isLoadingMore: boolean;
    hasMore: boolean;
    loadMore: () => Promise<void>;
    addNewMessage: (message: Message) => void;
    addMessages: (newMessages: Message[], prepend?: boolean) => void;
    resetMessages: (messages?: Message[]) => void;
    totalCount: number;
}

export function useMessageLoader({
    initialMessages = [],
    onLoadMore,
    pageSize = 50
}: UseMessageLoaderProps): UseMessageLoaderReturn {
    const [messages, setMessages] = useState<Message[]>(initialMessages);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const [totalCount, setTotalCount] = useState(initialMessages.length);

    // 追踪已加载的页面
    const loadedPagesRef = useRef<Set<number>>(new Set([0])); // 第0页是初始消息
    const currentPageRef = useRef(0);

    // 加载更多历史消息
    const loadMore = useCallback(async () => {
        if (!onLoadMore || isLoadingMore || !hasMore) return;

        const nextPage = currentPageRef.current + 1;

        // 避免重复加载同一页
        if (loadedPagesRef.current.has(nextPage)) {
            setHasMore(false);
            return;
        }

        setIsLoadingMore(true);

        try {
            const offset = nextPage * pageSize;
            console.log(`[useMessageLoader] Loading page ${nextPage} (offset: ${offset}, limit: ${pageSize})`);

            const newMessages = await onLoadMore(offset, pageSize);

            console.log(`[useMessageLoader] Received ${newMessages.length} new messages`);

            if (newMessages.length === 0 || newMessages.length < pageSize) {
                setHasMore(false);
            }

            if (newMessages.length > 0) {
                // 过滤掉可能已经存在的消息（避免重复）
                setMessages(prevMessages => {
                    const existingIds = new Set(prevMessages.map(msg => msg.id));
                    const filteredNewMessages = newMessages.filter(msg => !existingIds.has(msg.id));

                    console.log(`[useMessageLoader] Added ${filteredNewMessages.length} unique messages (filtered ${newMessages.length - filteredNewMessages.length} duplicates)`);

                    if (filteredNewMessages.length > 0) {
                        // 合并历史消息（新加载的）和现有消息
                        const allMessages = [...filteredNewMessages, ...prevMessages];

                        // 对所有消息重新排序，确保顺序正确
                        const sortedMessages = allMessages.sort((a, b) => {
                            const aTime = new Date(a.timestamp).getTime();
                            const bTime = new Date(b.timestamp).getTime();

                            if (aTime === bTime) {
                                // 时间戳相同时，按NATS序列号排序
                                const aSeq = a.natsSequence || 0;
                                const bSeq = b.natsSequence || 0;
                                return aSeq - bSeq;
                            }

                            return aTime - bTime;
                        });

                        console.log(`[useMessageLoader] Merged and sorted ${sortedMessages.length} total messages`);
                        return sortedMessages;
                    }
                    return prevMessages;
                });

                loadedPagesRef.current.add(nextPage);
                currentPageRef.current = nextPage;
                setTotalCount(prev => prev + newMessages.length);
            } else {
                setHasMore(false);
            }
        } catch (error) {
            console.error("Failed to load more messages:", error);
            setHasMore(false);
        } finally {
            setIsLoadingMore(false);
        }
    }, [onLoadMore, isLoadingMore, hasMore, pageSize]);

    // 添加新消息（实时消息，添加到底部）
    const addNewMessage = useCallback((newMessage: Message) => {
        setMessages(prevMessages => {
            // 检查是否已存在相同的消息（避免重复）
            const exists = prevMessages.some(msg => msg.id === newMessage.id);
            if (exists) {
                return prevMessages;
            }
            return [...prevMessages, newMessage];
        });
        setTotalCount(prev => prev + 1);
    }, []);

    // 批量添加消息（用于初始化或批量操作）
    const addMessages = useCallback((newMessages: Message[], prepend = false) => {
        if (newMessages.length === 0) return;

        setMessages(prevMessages => {
            if (prepend) {
                return [...newMessages, ...prevMessages];
            } else {
                return [...prevMessages, ...newMessages];
            }
        });
        setTotalCount(prev => prev + newMessages.length);
    }, []);

    // 重置消息列表
    const resetMessages = useCallback((newMessages: Message[] = []) => {
        setMessages(newMessages);
        setTotalCount(newMessages.length);
        setHasMore(true);
        setIsLoadingMore(false);
        loadedPagesRef.current = new Set(newMessages.length > 0 ? [0] : []);
        currentPageRef.current = 0;
    }, []);

    return {
        messages,
        isLoadingMore,
        hasMore,
        loadMore,
        addNewMessage,
        addMessages,
        resetMessages,
        totalCount
    };
}