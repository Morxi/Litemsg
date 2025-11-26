import { useState, useCallback, useRef, useMemo } from "react";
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
    setTotalCount: (count: number) => void;
    // 新增：获取虚拟数组（包含占位符）
    virtualMessages: (Message | null)[];
    // 新增：检查某个索引的消息是否已加载
    isMessageLoaded: (index: number) => boolean;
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
    const loadedPagesRef = useRef<Set<number>>(new Set()); // 还没有加载任何历史页面
    const currentPageRef = useRef(-1);
    const messagesLengthRef = useRef(messages.length);

    // 追踪已加载消息的范围（相对于总消息数）
    const [loadedRange, setLoadedRange] = useState<{ start: number; end: number }>({ start: 0, end: 0 });

    // 创建虚拟数组（包含占位符）
    const virtualMessages = useMemo(() => {
        console.log(`[useMessageLoader] Creating virtualMessages: totalCount=${totalCount}, messages.length=${messages.length}, loadedRange=`, loadedRange);

        if (totalCount === 0) {
            console.log('[useMessageLoader] Total count is 0, returning empty array');
            return [];
        }

        const result: (Message | null)[] = new Array(totalCount);
        console.log(`[useMessageLoader] Created result array with length ${totalCount}`);

        // 将已加载的消息填充到对应位置
        messages.forEach((message, localIndex) => {
            // 计算这个消息在总列表中的实际位置
            const globalIndex = loadedRange.start + localIndex;
            if (globalIndex >= 0 && globalIndex < totalCount) {
                result[globalIndex] = message;
                console.log(`[useMessageLoader] Mapped message at localIndex ${localIndex} to globalIndex ${globalIndex}`);
            }
        });

        console.log(`[useMessageLoader] VirtualMessages created. Filled slots: ${result.filter(m => m !== null).length}, Total slots: ${result.length}`);
        return result;
    }, [totalCount, messages, loadedRange]);

    // 检查某个索引的消息是否已加载
    const isMessageLoaded = useCallback((index: number) => {
        return index >= 0 && index < totalCount && virtualMessages[index] !== null;
    }, [virtualMessages, totalCount]);

    // 更新消息长度 ref
    const updateMessagesLength = useCallback((newMessages: Message[]) => {
        messagesLengthRef.current = newMessages.length;
    }, []);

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
                        updateMessagesLength(sortedMessages);

                        // 更新加载范围
                        setLoadedRange(prev => ({
                            start: Math.max(0, prev.start - filteredNewMessages.length),
                            end: prev.end
                        }));

                        return sortedMessages;
                    }
                    return prevMessages;
                });

                loadedPagesRef.current.add(nextPage);
                currentPageRef.current = nextPage;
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
            const newMessages = [...prevMessages, newMessage];
            updateMessagesLength(newMessages);
            return newMessages;
        });
        setTotalCount(prev => prev + 1);
    }, [updateMessagesLength]);

    // 批量添加消息（用于初始化或批量操作）
    const addMessages = useCallback((newMessages: Message[], prepend = false) => {
        if (newMessages.length === 0) return;

        setMessages(prevMessages => {
            const resultMessages = prepend ? [...newMessages, ...prevMessages] : [...prevMessages, ...newMessages];
            updateMessagesLength(resultMessages);
            return resultMessages;
        });
        setTotalCount(prev => prev + newMessages.length);
    }, [updateMessagesLength]);

    // 重置消息列表
    const resetMessages = useCallback((newMessages: Message[] = []) => {
        setMessages(newMessages);
        updateMessagesLength(newMessages);

        // 不要直接设置 totalCount，等待外部通过 setTotalCount 设置
        // 这里先设置为消息数量，但会在 setTotalCountFromStore 中被更新
        setTotalCount(newMessages.length);

        setHasMore(true);
        setIsLoadingMore(false);
        loadedPagesRef.current = new Set(); // 还没有加载任何历史页面
        currentPageRef.current = -1; // 从 -1 开始，这样第一次 loadMore 会加载 page 0

        console.log(`[useMessageLoader] resetMessages called with ${newMessages.length} messages`);

        // 初始加载范围：假设我们加载的是最新50条消息
        if (newMessages.length > 0) {
            // 我们不知道真正的总数，先假设就是我们有的消息数量
            // 这会在 setTotalCountFromStore 中被修正
            setLoadedRange({
                start: 0,
                end: newMessages.length - 1
            });
        } else {
            setLoadedRange({ start: 0, end: 0 });
        }
    }, [updateMessagesLength]);

    // 设置总消息数（从store同步）
    const setTotalCountFromStore = useCallback((count: number) => {
        console.log(`[useMessageLoader] setTotalCountFromStore called with: ${count}`);
        setTotalCount(count);

        // 更新 loadedRange，假设我们当前的消息是最新的
        setLoadedRange(prev => {
            const currentMessagesLength = messagesLengthRef.current;
            const newStart = Math.max(0, count - currentMessagesLength);
            const newEnd = count - 1;

            console.log(`[useMessageLoader] Updating loadedRange from [${prev.start}, ${prev.end}] to [${newStart}, ${newEnd}]`);

            return {
                start: newStart,
                end: newEnd
            };
        });

        // 使用 ref 获取当前消息数量
        const currentMessagesLength = messagesLengthRef.current;
        const hasMore = currentMessagesLength < count;
        setHasMore(hasMore);
        console.log(`[useMessageLoader] setTotalCount: ${count}, current messages: ${currentMessagesLength}, hasMore: ${hasMore}`);
    }, []);

    return {
        messages,
        isLoadingMore,
        hasMore,
        loadMore,
        addNewMessage,
        addMessages,
        resetMessages,
        totalCount,
        setTotalCount: setTotalCountFromStore,
        virtualMessages,
        isMessageLoaded
    };
}