import type { Message } from "@/components/dashboard/types";
import { useCallback, useRef, useState } from "react";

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
    pageSize = 30 // 减小默认页面大小，提高懒加载效果
}: UseMessageLoaderProps): UseMessageLoaderReturn {
    const hasInitialLocalMessages = initialMessages.length > pageSize;
    const [messages, setMessages] = useState<Message[]>(() => {
        // 初始时只显示最新的pageSize条消息，而不是所有消息
        return hasInitialLocalMessages
            ? initialMessages.slice(-pageSize)
            : initialMessages;
    });
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(() => {
        // 如果有本地消息或者有服务器加载函数，就认为可能有更多消息
        return hasInitialLocalMessages || !!onLoadMore;
    });
    const [totalCount, setTotalCount] = useState(initialMessages.length);

    // 追踪已加载的页面和剩余消息
    const loadedPagesRef = useRef<Set<number>>(new Set([0])); // 第0页是初始消息
    const currentPageRef = useRef(0);
    const remainingMessagesRef = useRef<Message[]>(
        hasInitialLocalMessages
            ? initialMessages.slice(0, -pageSize)
            : []
    );

    
    // 加载更多历史消息 - 修复无限加载问题
    const loadMore = useCallback(async () => {
        if (isLoadingMore || !hasMore) return;

        setIsLoadingMore(true);

        try {
            // 首先检查是否有本地存储的早期消息
            if (remainingMessagesRef.current.length > 0) {
                const messagesToLoad = remainingMessagesRef.current.slice(-pageSize);
                remainingMessagesRef.current = remainingMessagesRef.current.slice(0, -pageSize);

                console.log(`[useMessageLoader] Loading ${messagesToLoad.length} messages from local cache`);
                console.log(`[useMessageLoader] Remaining local messages: ${remainingMessagesRef.current.length}`);

                setMessages(prevMessages => {
                    const allMessages = [...messagesToLoad, ...prevMessages];
                    return allMessages.sort((a, b) => {
                        const aTime = new Date(a.timestamp).getTime();
                        const bTime = new Date(b.timestamp).getTime();

                        if (aTime === bTime) {
                            const aSeq = a.natsSequence || 0;
                            const bSeq = b.natsSequence || 0;
                            return aSeq - bSeq;
                        }

                        return aTime - bTime;
                    });
                });

                // 只有当本地消息和服务器加载都完成时才设置hasMore为false
                if (remainingMessagesRef.current.length === 0) {
                    if (onLoadMore) {
                        // 本地消息用完了，但还可以从服务器加载，保持hasMore为true
                        console.log(`[useMessageLoader] Local cache exhausted, can still load from server`);
                        // setHasMore(true); // 保持当前状态
                    } else {
                        // 没有服务器加载函数，真的没有更多消息了
                        console.log(`[useMessageLoader] No more messages available`);
                        setHasMore(false);
                    }
                }
            } else if (onLoadMore) {
                // 从服务器加载更多历史消息
                const nextPage = currentPageRef.current + 1;

                // 检查是否已经加载过这个页面，如果是则尝试下一页
                if (loadedPagesRef.current.has(nextPage)) {
                    console.log(`[useMessageLoader] Page ${nextPage} already loaded, trying next page`);
                    currentPageRef.current = nextPage; // 跳过已加载的页面
                    // 不要return，继续尝试下一页
                }

                const offset = nextPage * pageSize;
                console.log(`[useMessageLoader] Loading page ${nextPage} from server (offset: ${offset}, limit: ${pageSize})`);

                const newMessages = await onLoadMore(offset, pageSize);

                console.log(`[useMessageLoader] Received ${newMessages.length} new messages from server`);

                if (newMessages.length === 0) {
                    // 服务器真的没有更多消息了
                    console.log(`[useMessageLoader] Server returned no messages, setting hasMore to false`);
                    setHasMore(false);
                } else if (newMessages.length > 0) {
                    // 过滤掉可能已经存在的消息（避免重复）
                    setMessages(prevMessages => {
                        const existingIds = new Set(prevMessages.map(msg => msg.id));
                        const filteredNewMessages = newMessages.filter(msg => !existingIds.has(msg.id));

                        console.log(`[useMessageLoader] Added ${filteredNewMessages.length} unique messages from server`);

                        if (filteredNewMessages.length > 0) {
                            const allMessages = [...filteredNewMessages, ...prevMessages];
                            const sortedMessages = allMessages.sort((a, b) => {
                                const aTime = new Date(a.timestamp).getTime();
                                const bTime = new Date(b.timestamp).getTime();

                                if (aTime === bTime) {
                                    const aSeq = a.natsSequence || 0;
                                    const bSeq = b.natsSequence || 0;
                                    return aSeq - bSeq;
                                }

                                return aTime - bTime;
                            });

                            return sortedMessages;
                        }
                        return prevMessages;
                    });

                    loadedPagesRef.current.add(nextPage);
                    currentPageRef.current = nextPage;
                    setTotalCount(prev => prev + newMessages.length);

                    // 只有当返回的消息少于页面大小时才认为可能没有更多消息了
                    // 但不要立即设置为false，让下次尝试来确认
                    if (newMessages.length < pageSize) {
                        console.log(`[useMessageLoader] Server returned fewer messages than page size, may be near end`);
                        // 不要立即设置false，让下次加载来确认
                    }
                }
            } else {
                console.log(`[useMessageLoader] No local messages and no server loader, setting hasMore to false`);
                setHasMore(false);
            }
        } catch (error) {
            console.error("Failed to load more messages:", error);
            // 不要因为一次错误就设置hasMore为false，可能只是网络问题
        } finally {
            setIsLoadingMore(false);
        }
    }, [isLoadingMore, hasMore, onLoadMore, pageSize]);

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
        const hasNewLocalMessages = newMessages.length > pageSize;
        // 优化重置逻辑：初始只显示最新的pageSize条消息
        const displayMessages = hasNewLocalMessages
            ? newMessages.slice(-pageSize)
            : newMessages;

        
        setMessages(displayMessages);
        setTotalCount(newMessages.length);
        // 更准确的hasMore判断
        setHasMore(hasNewLocalMessages || !!onLoadMore);
        setIsLoadingMore(false);

        // 重新初始化引用
        loadedPagesRef.current = new Set(newMessages.length > 0 ? [0] : []);
        currentPageRef.current = 0;
        remainingMessagesRef.current = hasNewLocalMessages
            ? newMessages.slice(0, -pageSize)
            : [];

            }, [pageSize, onLoadMore]);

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