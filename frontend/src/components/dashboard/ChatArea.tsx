import MessageInput from "@/components/dashboard/MessageInput";
import VirtualMessageList from "@/components/dashboard/VirtualMessageList";
import { Upload } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";
import type { Message } from "@/components/dashboard/types";
import type { ChangeEvent, DragEvent, FormEvent, MouseEvent, RefObject } from "react";
import { useMessageLoader } from "@/hooks/useMessageLoader";
import { useCallback, useEffect, useRef } from "react";

interface ChatAreaProps {
    isDragging: boolean;
    selectedChannel: string | null;
    isAuthenticated: boolean;
    selectedChannelInfo?: Channel | null;
    onDragEnter: (e: DragEvent) => void;
    onDragLeave: (e: DragEvent) => void;
    onDragOver: (e: DragEvent) => void;
    onDrop: (e: DragEvent) => void;
    currentMessages: Message[];
    uploadingFiles: string[];
    userMetadataMap: Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>;
    onMessageContextMenu: (e: MouseEvent, message: Message) => void;
    fileInputRef: RefObject<HTMLInputElement | null>;
    onFileSelect: (e: ChangeEvent<HTMLInputElement>) => void;
    onSendMessage: (e: FormEvent<HTMLFormElement>) => void;
    messageInput: string;
    onMessageInputChange: (value: string) => void;
    messagePlaceholder: string;
    connected: boolean;     // NATS连接状态（用于显示）
    canSend: boolean;       // 是否可以发送消息
    nickname?: string | null;
    // 虚拟列表相关props
    onLoadMoreMessages: (channelId: string, offset: number, limit: number) => Promise<Message[]>;
}

export default function ChatArea({
    isDragging,
    selectedChannel,
    isAuthenticated,
    selectedChannelInfo,
    onDragEnter,
    onDragLeave,
    onDragOver,
    onDrop,
    currentMessages,
    uploadingFiles,
    userMetadataMap,
    onMessageContextMenu,
    fileInputRef,
    onFileSelect,
    onSendMessage,
    messageInput,
    onMessageInputChange,
    messagePlaceholder,
    connected,
    canSend,
    nickname,
    onLoadMoreMessages
}: ChatAreaProps) {
    // 创建加载更多消息的包装函数
    const handleLoadMore = useCallback(async (offset: number, limit: number) => {
        if (!onLoadMoreMessages || !selectedChannel) return [];
        return onLoadMoreMessages(selectedChannel, offset, limit);
    }, [onLoadMoreMessages, selectedChannel]);

    
    // 使用消息加载Hook
    const messageLoader = useMessageLoader({
        initialMessages: currentMessages,
        onLoadMore: handleLoadMore,
        pageSize: 100 // 每次加载100条消息
    });

    // 监听 currentMessages 的变化，同步到 messageLoader
    useEffect(() => {
        console.log(`[ChatArea] Message sync effect triggered: selectedChannel=${selectedChannel}, currentMessages.length=${currentMessages.length}, messageLoader.messages.length=${messageLoader.messages.length}`);

        // 如果没有选择频道，不处理
        if (!selectedChannel) {
            console.log('[ChatArea] No selected channel, skipping message sync');
            return;
        }

        // 如果messageLoader还没有消息，初始化它
        if (messageLoader.messages.length === 0 && currentMessages.length > 0) {
            console.log('[ChatArea] Initializing messageLoader with currentMessages:', currentMessages.length);
            messageLoader.resetMessages(currentMessages);
        } else if (messageLoader.messages.length > 0) {
            // 处理新消息添加
            const currentMessageIds = new Set(messageLoader.messages.map(msg => msg.id));
            const newMessages = currentMessages.filter(msg => !currentMessageIds.has(msg.id));

            console.log(`[ChatArea] Message sync: loader has ${messageLoader.messages.length}, current has ${currentMessages.length}, new messages: ${newMessages.length}`);

            // 批量添加新消息（应该按时间顺序添加）
            if (newMessages.length > 0) {
                console.log(`[ChatArea] Adding ${newMessages.length} new messages to messageLoader`);
                // 确保消息按时间戳排序，同一秒内的消息按NATS序列号排序
                const sortedNewMessages = newMessages.sort((a, b) => {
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
                messageLoader.addMessages(sortedNewMessages, false);
            }
        } else {
            console.log(`[ChatArea] No messages to sync: selectedChannel=${selectedChannel}, currentMessages.length=${currentMessages.length}`);
        }
    }, [selectedChannel, currentMessages, messageLoader]);

    // 频道切换时重置 messageLoader
    const prevSelectedChannelRef = useRef(selectedChannel);
    useEffect(() => {
        // 检测频道切换
        if (prevSelectedChannelRef.current !== selectedChannel) {
            console.log(`[ChatArea] Channel switched from ${prevSelectedChannelRef.current} to ${selectedChannel}, currentMessages.length=${currentMessages.length}`);
            prevSelectedChannelRef.current = selectedChannel;

            // 重置 messageLoader 以准备新频道的消息
            if (selectedChannel && currentMessages.length >= 0) {
                console.log(`[ChatArea] Resetting messageLoader for new channel with ${currentMessages.length} messages`);
                messageLoader.resetMessages(currentMessages);
            }
        }
    }, [selectedChannel, currentMessages, messageLoader]);

    const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;

    return (
        <div
            className="flex-1 flex flex-col bg-background relative"
            onDragEnter={onDragEnter}
            onDragLeave={onDragLeave}
            onDragOver={onDragOver}
            onDrop={onDrop}
        >
            {/* Drag Overlay */}
            {isDragging && selectedChannel && canUpload && (
                <div className="absolute inset-0 z-50 bg-primary/10 border-4 border-dashed border-primary flex items-center justify-center">
                    <div className="text-center">
                        <Upload className="h-16 w-16 mx-auto mb-4 text-primary" />
                        <p className="text-xl font-semibold text-foreground">Drop files to upload</p>
                        <p className="text-sm text-muted-foreground mt-2">Release to upload files to this channel</p>
                    </div>
                </div>
            )}

            {/* 虚拟消息列表 - 优先使用懒加载的消息 */}
            <VirtualMessageList
                messages={messageLoader.messages}
                uploadingFiles={uploadingFiles}
                selectedChannel={selectedChannel}
                userMetadataMap={userMetadataMap}
                onMessageContextMenu={onMessageContextMenu}
                onLoadMore={messageLoader.loadMore}
                isLoadingMore={messageLoader.isLoadingMore}
                hasMore={messageLoader.hasMore}
            />

            <MessageInput
                fileInputRef={fileInputRef}
                onFileSelect={onFileSelect}
                onSendMessage={onSendMessage as (e: FormEvent<Element>) => void}
                messageInput={messageInput}
                onMessageInputChange={onMessageInputChange}
                placeholder={messagePlaceholder}
                isAuthenticated={isAuthenticated as boolean}
                selectedChannelInfo={selectedChannelInfo as Channel | null}
                connected={connected as boolean}
                canSend={canSend as boolean}
                nickname={nickname as string | null}
                selectedChannel={selectedChannel as string | null}
            />
        </div>
    );
}
