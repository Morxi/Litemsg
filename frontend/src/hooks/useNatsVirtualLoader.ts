import { useCallback } from "react";
import { logger } from "@/lib/logger";
import type { Message } from "@/components/dashboard/types";
import type { Channel } from "@/hooks/useNatsClient";

interface ApiMessage {
    ID?: string;
    id?: string;
    Channel?: string;
    channel?: string;
    Nickname?: string;
    nickname?: string;
    Content?: string;
    content?: string;
    Timestamp?: number;
    timestamp?: number;
    Pubkey?: string;
    pubkey?: string;
    Edited?: boolean;
    edited?: boolean;
    MessageType?: string;
    messageType?: string;
    [key: string]: unknown;
}

interface UseNatsVirtualLoaderProps {
    channels: Channel[];
}

export function useNatsVirtualLoader({ channels }: UseNatsVirtualLoaderProps) {
    // 加载历史消息的函数
    const loadMoreMessages = useCallback(async (
        channelId: string,
        offset: number,
        limit: number
    ): Promise<Message[]> => {
        try {
            // 查找频道信息
            const channel = channels.find(ch => ch.id === channelId);
            if (!channel) {
                console.warn(`Channel ${channelId} not found`);
                return [];
            }

            // 计算实际需要的limit（考虑已加载的消息数）
            const actualLimit = Math.min(limit, 100); // 最大限制100条

            // 使用API获取历史消息
            const response = await fetch(`/api/channels/${channelId}/messages/persisted?limit=${actualLimit}&offset=${offset}`);

            if (!response.ok) {
                throw new Error(`Failed to fetch messages: ${response.statusText}`);
            }

            const data = await response.json();

            // API直接返回消息数组，不是包装在messages字段中
            const messagesArray = Array.isArray(data) ? data : (data.messages || []);

            // 转换消息格式并过滤重复项
            const formattedMessages: Message[] = messagesArray.map((msg: ApiMessage) => ({
                id: msg.ID || msg.id, // 后端使用ID字段
                channel: msg.Channel || msg.channel,
                nickname: msg.Nickname || msg.nickname,
                content: msg.Content || msg.content,
                timestamp: msg.Timestamp || msg.timestamp,
                pubkey: msg.Pubkey || msg.pubkey,
                edited: msg.edited || msg.type === "update",
                messageType: msg.type,
                natsSequence: msg.nats_sequence || msg.NatsSequence, // 添加NATS序列号
            }));

            // 后端返回的是时间倒序（最新在前），但虚拟列表需要时间正序显示
            // 所以需要反转消息数组，让最老的消息在前
            let sortedMessages = formattedMessages.reverse();

            // 对于时间戳相同的消息，按NATS序列号排序以确保正确顺序
            sortedMessages = sortedMessages.sort((a, b) => {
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

            logger.log(`[VirtualLoader] Loaded ${formattedMessages.length} messages for channel ${channelId} (offset: ${offset})`);
            logger.log(`[VirtualLoader] API Response sample (first 2 after sort):`, sortedMessages.slice(0, 2));
            logger.log(`[VirtualLoader] Message timestamp range:`, {
                oldest: sortedMessages[0]?.timestamp,
                newest: sortedMessages[sortedMessages.length - 1]?.timestamp,
                total: sortedMessages.length
            });

            // 检查是否有时间戳相同的消息
            const timestampGroups = new Map();
            formattedMessages.forEach(msg => {
                const ts = new Date(msg.timestamp).getTime();
                if (!timestampGroups.has(ts)) {
                    timestampGroups.set(ts, []);
                }
                timestampGroups.get(ts).push(msg);
            });

            for (const [ts, msgs] of timestampGroups.entries()) {
                if (msgs.length > 1) {
                    logger.log(`[VirtualLoader] Found ${msgs.length} messages with same timestamp ${new Date(ts).toISOString()}`);
                }
            }

            return sortedMessages;
        } catch (error) {
            console.error("Failed to load more messages:", error);
            return [];
        }
    }, [channels]);

    return {
        loadMoreMessages
    };
}