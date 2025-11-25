import MessageInput from "@/components/dashboard/MessageInput";
import VirtualMessageList from "@/components/dashboard/VirtualMessageList";
import { Upload, MessageSquare, Hash, Users, Bookmark, Loader2 } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";
import type { Message } from "@/components/dashboard/types";
import type { ChangeEvent, DragEvent, FormEvent, MouseEvent, RefObject } from "react";
import { useMessageLoader } from "@/hooks/useMessageLoader";
import { useChannelInfo, type ExplicitChannelType } from "@/hooks/useChannelInfo";
import { useCallback, useEffect } from "react";
import type { Conversation } from "@/lib/api";

// 频道类型联合类型
export type ChannelType = 'public' | 'private' | 'dm' | 'conversation' | 'group' | 'saved-messages' | 'discover';

interface ChatAreaProps {
    isDragging: boolean;
    selectedChannel: string | null;
    isAuthenticated: boolean;
    initialChannelInfo?: Channel | Conversation | null;
    channelType?: ChannelType; // UI类型，用于显示不同的图标和行为
    explicitChannelType: ExplicitChannelType | 'special'; // API类型，必须明确指定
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
    // 额外的频道特定功能
    canUpload?: boolean;
    canSendMessages?: boolean;
    // 频道信息更新回调
    onChannelInfoUpdated?: (channelInfo: Channel | Conversation | null) => void;
}

export default function ChatArea({
    isDragging,
    selectedChannel,
    isAuthenticated,
    initialChannelInfo,
    channelType,
    explicitChannelType,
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
    onLoadMoreMessages,
    canUpload,
    canSendMessages,
    onChannelInfoUpdated
}: ChatAreaProps) {

    // 使用新的 hook 来管理频道信息 - 必须明确指定类型
    const {
        channelInfo: selectedChannelInfo,
        isLoading: isChannelInfoLoading,
        error: channelInfoError
    } = useChannelInfo({
        selectedChannel,
        isAuthenticated,
        channelType: explicitChannelType,
        initialChannelInfo,
        onChannelInfoUpdated
    });

    // 直接使用传入的 channelType，不做任何推断
    const currentChannelType = channelType || 'public';

    // 根据频道类型确定权限
    const effectiveCanUpload = canUpload ?? (
        isAuthenticated ||
        (selectedChannelInfo && 'allow_guest_uploads' in selectedChannelInfo && selectedChannelInfo.allow_guest_uploads) ||
        (selectedChannelInfo && 'type' in selectedChannelInfo && selectedChannelInfo.type === 'dm')
    );

    const effectiveCanSendMessages = canSendMessages ?? (
        isAuthenticated ||
        (selectedChannelInfo && 'allow_guest_messages' in selectedChannelInfo && selectedChannelInfo.allow_guest_messages) ||
        currentChannelType === 'dm' ||
        currentChannelType === 'saved-messages'
    );

    // 创建加载更多消息的包装函数
    const handleLoadMore = useCallback(async (offset: number, limit: number) => {
        if (!onLoadMoreMessages || !selectedChannel) return [];
        return onLoadMoreMessages(selectedChannel, offset, limit);
    }, [onLoadMoreMessages, selectedChannel]);

    // 确保初始消息按时间正序排列，同一秒内的消息按NATS序列号排序
    const sortedInitialMessages = [...currentMessages].sort((a, b) => {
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

    // 使用消息加载Hook
    const messageLoader = useMessageLoader({
        initialMessages: sortedInitialMessages,
        onLoadMore: handleLoadMore,
        pageSize: 50
    });

    // 当频道改变时重置消息
    useEffect(() => {
        const sortedMessages = [...currentMessages].sort((a, b) => {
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
        messageLoader.resetMessages(sortedMessages);
    }, [selectedChannel]);

    // 监听currentMessages的变化，添加新消息到messageLoader
    useEffect(() => {
        // 只有当messageLoader已经有消息时才处理新消息添加
        if (messageLoader.messages.length > 0) {
            const currentMessageIds = new Set(messageLoader.messages.map(msg => msg.id));
            const newMessages = currentMessages.filter(msg => !currentMessageIds.has(msg.id));

            // 批量添加新消息（应该按时间顺序添加）
            if (newMessages.length > 0) {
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
        }
    }, [currentMessages]);

    // 获取频道图标
    const getChannelIcon = (type: ChannelType) => {
        switch (type) {
            case 'dm':
                return <MessageSquare className="h-4 w-4" />;
            case 'group':
                return <Users className="h-4 w-4" />;
            case 'saved-messages':
                return <Bookmark className="h-4 w-4" />;
            case 'discover':
                return <Hash className="h-4 w-4" />;
            case 'private':
                return <Hash className="h-4 w-4 text-red-500" />;
            default:
                return <Hash className="h-4 w-4" />;
        }
    };

    // 获取频道类型特定的占位符文本
    const getPlaceholderText = () => {
        if (messagePlaceholder) return messagePlaceholder;

        switch (currentChannelType) {
            case 'dm':
                return "Send a private message...";
            case 'group':
                return "Send a message to the group...";
            case 'saved-messages':
                return "Save a note to yourself...";
            case 'discover':
                return "Select a channel to start chatting...";
            default:
                return `Send a message to ${selectedChannelInfo?.name || 'channel'}...`;
        }
    };

    return (
        <div
            className="flex-1 flex flex-col bg-background relative"
            onDragEnter={onDragEnter}
            onDragLeave={onDragLeave}
            onDragOver={onDragOver}
            onDrop={onDrop}
        >
            {/* Loading State */}
            {isChannelInfoLoading && (
                <div className="flex-1 flex items-center justify-center">
                    <div className="text-center">
                        <Loader2 className="h-8 w-8 mx-auto mb-4 animate-spin text-primary" />
                        <p className="text-sm text-muted-foreground">Loading channel information...</p>
                    </div>
                </div>
            )}

            {/* Error State */}
            {channelInfoError && !isChannelInfoLoading && (
                <div className="flex-1 flex items-center justify-center">
                    <div className="text-center">
                        <p className="text-sm text-destructive">Failed to load channel information</p>
                        <p className="text-xs text-muted-foreground mt-1">{channelInfoError}</p>
                    </div>
                </div>
            )}

            {!isChannelInfoLoading && !channelInfoError && (
                <>
                    {/* Drag Overlay */}
                    {isDragging && selectedChannel && effectiveCanUpload && (
                        <div className="absolute inset-0 z-50 bg-primary/10 border-4 border-dashed border-primary flex items-center justify-center">
                            <div className="text-center">
                                <Upload className="h-16 w-16 mx-auto mb-4 text-primary" />
                                <p className="text-xl font-semibold text-foreground">Drop files to upload</p>
                                <p className="text-sm text-muted-foreground mt-2">
                                    {getChannelIcon(currentChannelType)}
                                    <span className="ml-2">
                                        Release to upload files to this {currentChannelType === 'dm' ? 'conversation' : 'channel'}
                                    </span>
                                </p>
                            </div>
                        </div>
                    )}

                    {/* 特殊频道类型的空状态 */}
                    {!currentMessages.length && currentChannelType === 'discover' && (
                        <div className="flex-1 flex items-center justify-center">
                            <div className="text-center">
                                {getChannelIcon(currentChannelType)}
                                <h3 className="text-lg font-semibold mt-2">Discover Channels</h3>
                                <p className="text-muted-foreground mt-1">Browse public channels or find users to start conversations</p>
                            </div>
                        </div>
                    )}

                    {!currentMessages.length && currentChannelType === 'saved-messages' && (
                        <div className="flex-1 flex items-center justify-center">
                            <div className="text-center">
                                {getChannelIcon(currentChannelType)}
                                <h3 className="text-lg font-semibold mt-2">Saved Messages</h3>
                                <p className="text-muted-foreground mt-1">Your personal space to save notes and messages</p>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* 虚拟消息列表 - 只在不是加载状态且有有效频道信息时显示 */}
            {!isChannelInfoLoading && !channelInfoError &&
             (currentMessages.length > 0 || !['discover', 'saved-messages'].includes(currentChannelType)) && (
                <VirtualMessageList
                    messages={messageLoader.messages.length > 0 ? messageLoader.messages : currentMessages}
                    uploadingFiles={uploadingFiles}
                    selectedChannel={selectedChannel}
                    userMetadataMap={userMetadataMap}
                    onMessageContextMenu={onMessageContextMenu}
                    onLoadMore={messageLoader.loadMore}
                    isLoadingMore={messageLoader.isLoadingMore}
                    hasMore={messageLoader.hasMore}
                    autoScroll={true}
                    channelType={currentChannelType}
                />
            )}

            {/* MessageInput - 只在可以发送消息且不是加载状态的频道类型中显示 */}
            {!isChannelInfoLoading && !channelInfoError &&
             effectiveCanSendMessages && !['discover'].includes(currentChannelType) && (
                <MessageInput
                    fileInputRef={fileInputRef}
                    onFileSelect={onFileSelect}
                    onSendMessage={onSendMessage as (e: FormEvent<Element>) => void}
                    messageInput={messageInput}
                    onMessageInputChange={onMessageInputChange}
                    placeholder={getPlaceholderText()}
                    isAuthenticated={isAuthenticated as boolean}
                    selectedChannelInfo={selectedChannelInfo as Channel | null}
                    connected={connected ?? false}
                    nickname={nickname as string | null}
                    selectedChannel={selectedChannel as string | null}
                    canUpload={effectiveCanUpload}
                    channelType={currentChannelType}
                />
            )}
        </div>
    );
}
