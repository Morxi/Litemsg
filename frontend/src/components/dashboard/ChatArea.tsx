import MessageInput from "@/components/dashboard/MessageInput";
import VirtualMessageList from "@/components/dashboard/VirtualMessageList";
import { Upload } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";
import type { Message } from "@/components/dashboard/types";
import type { ChangeEvent, DragEvent, FormEvent, MouseEvent, RefObject } from "react";
import { useMessageLoader } from "@/hooks/useMessageLoader";
import { useCallback, useEffect, useMemo } from "react";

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
    connected: boolean;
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

    // 当频道改变时重置消息
    useEffect(() => {
        if (selectedChannel) {
            messageLoader.resetMessages(currentMessages);
        }
    }, [selectedChannel, currentMessages]);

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
                autoScroll={true}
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
                nickname={nickname as string | null}
                selectedChannel={selectedChannel as string | null}
            />
        </div>
    );
}
