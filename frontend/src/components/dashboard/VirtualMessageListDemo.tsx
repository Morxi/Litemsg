import React, { useState } from "react";
import VirtualMessageList from "./VirtualMessageList";
import MessageList from "./MessageList";
import type { Message } from "@/components/dashboard/types";
import { Button } from "@/components/ui/button";
import { Settings } from "lucide-react";

// 生成测试消息数据
const generateTestMessages = (count: number): Message[] => {
    return Array.from({ length: count }, (_, index) => ({
        id: `msg-${index}`,
        channel: "test-channel",
        nickname: `User${index % 10 + 1}`,
        content: `这是测试消息 ${index + 1}。`.repeat(Math.floor(Math.random() * 5) + 1),
        timestamp: new Date(Date.now() - (count - index) * 60000).toISOString(),
        pubkey: `pubkey-${index % 10 + 1}`,
        edited: index % 20 === 0,
    }));
};

export default function VirtualMessageListDemo() {
    const [useVirtual, setUseVirtual] = useState(true);
    const [messages, setMessages] = useState<Message[]>(() => generateTestMessages(200));

    const userMetadataMap = new Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>(
        Array.from({ length: 10 }, (_, index) => [
            `pubkey-${index + 1}`,
            {
                is_admin: index === 0,
                avatar: null,
                id: `user-${index + 1}`
            }
        ])
    );

    const handleLoadMore = async () => {
        // 模拟加载更多历史消息
        await new Promise(resolve => setTimeout(resolve, 1000));
        const newMessages = generateTestMessages(50);
        setMessages(prev => [...newMessages, ...prev]);
    };

    const handleContextMenu = (e: React.MouseEvent, message: Message) => {
        e.preventDefault();
        console.log("Context menu for message:", message);
    };

    const addMoreMessages = () => {
        const newMessages = generateTestMessages(10);
        setMessages(prev => [...prev, ...newMessages]);
    };

    return (
        <div className="h-screen flex flex-col">
            {/* 控制栏 */}
            <div className="p-4 border-b bg-muted/50">
                <div className="flex items-center gap-4">
                    <Button
                        variant="outline"
                        onClick={() => setUseVirtual(!useVirtual)}
                    >
                        <Settings className="h-4 w-4 mr-2" />
                        {useVirtual ? "切换到传统列表" : "切换到虚拟列表"}
                    </Button>

                    <Button variant="outline" onClick={addMoreMessages}>
                        添加10条新消息
                    </Button>

                    <span className="text-sm text-muted-foreground">
                        当前消息数: {messages.length}
                    </span>

                    <span className="text-sm text-muted-foreground">
                        模式: {useVirtual ? "虚拟列表" : "传统列表"}
                    </span>
                </div>
            </div>

            {/* 消息列表 */}
            <div className="flex-1">
                {useVirtual ? (
                    <VirtualMessageList
                        messages={messages}
                        uploadingFiles={[]}
                        selectedChannel="test-channel"
                        userMetadataMap={userMetadataMap}
                        onMessageContextMenu={handleContextMenu}
                        onLoadMore={handleLoadMore}
                        isLoadingMore={false}
                        hasMore={true}
                        autoScroll={true}
                    />
                ) : (
                    <MessageList
                        messages={messages}
                        uploadingFiles={[]}
                        selectedChannel="test-channel"
                        userMetadataMap={userMetadataMap}
                        onMessageContextMenu={handleContextMenu}
                    />
                )}
            </div>
        </div>
    );
}