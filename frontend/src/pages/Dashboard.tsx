import { useCallback, useEffect } from "react";
import { useLocation } from "react-router-dom";

import { usePushNotifications } from "@/hooks/usePushNotifications";
import { logger } from "@/lib/logger";
import { useDashboardStore } from "@/store/dashboardStore";
import { getPrivateKey } from "@/lib/crypto";
import { pb } from "@/lib/pocketbase";
import { LayoutDashboard, Server } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";
import type { UserChannel } from "@/lib/api";

// New modular components and hooks
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import ChatLayout from "@/components/dashboard/ChatLayout";
import FileUploadManager from "@/components/dashboard/FileUploadManager";
import ContextMenuManager from "@/components/dashboard/ContextMenuManager";
import { useChannelDataV2 } from "@/hooks/useChannelDataV2";
import { useGlobalNatsClient } from "@/hooks/useGlobalNatsClient";
import { useChannelActions } from "@/hooks/useChannelActions";
import { useChannelStore } from "@/store/stores/channelStore";

import type { Message as DashboardMessage } from "@/components/dashboard/types";

export default function Dashboard() {
    const location = useLocation();

    // Store selectors - get only what we need
    const store = useDashboardStore();
    const {
        isSettingsOpen,
        setIsSettingsOpen,
        isExportKeyOpen,
        setIsExportKeyOpen,
        showPrivateKey,
        setShowPrivateKey,
        copySuccess,
        setCopySuccess,
        autoSwitchOnNewMessage,
        toggleAutoSwitch,
        selectedChannel,
        setSelectedChannel,
        messageInput,
        setMessageInput,
        channelDialogOpen,
        setChannelDialogOpen,
        editChannelDialogOpen,
        setEditChannelDialogOpen,
        newChannelName,
        setNewChannelName,
        newChannelDescription,
        setNewChannelDescription,
        persistMessages,
        setPersistMessages,
        maxAge,
        setMaxAge,
        maxMsgs,
        setMaxMsgs,
        editChannelId,
        setEditChannelId,
        editChannelDescription,
        setEditChannelDescription,
        editPersistMessages,
        setEditPersistMessages,
        errorMessage,
        setErrorMessage,
        showServerStats,
        setShowServerStats,
        deleteChannelDialogOpen,
        setDeleteChannelDialogOpen,
        channelToDelete,
        setChannelToDelete,
        leaveChannelDialogOpen,
        setLeaveChannelDialogOpen,
        channelToLeave,
        setChannelToLeave,
        contextMenu,
        setContextMenu,
        botDialogOpen,
        setBotDialogOpen,
        createBotDialogOpen,
        setCreateBotDialogOpen,
        botManageChannel,
        setBotManageChannel,
        bots,
        setBots,
        newBotName,
        setNewBotName,
        newBotDescription,
        setNewBotDescription,
        botError,
        setBotError,
        uploadingFiles,
        setUploadingFiles,
        messageContextMenu,
        setMessageContextMenu,
        editMessageDialogOpen,
        setEditMessageDialogOpen,
        editingMessage,
        setEditingMessage,
        editMessageContent,
        setEditMessageContent,
        unreadCounts,
        setUnreadCounts,
        setLastReadTimestamp,
        userMetadataMap,
        mobileMenuOpen,
        setMobileMenuOpen,
        localChannels,
        enableUserSorting,
        memberDialogOpen,
        setMemberDialogOpen,
        manageMemberChannel,
        setManageMemberChannel
    } = store;

    // Use the new modular hooks and components
    return (
        <DashboardShell>
            {(authState) => {
                // Extract auth state
                const { isAuthenticated, isGuest, nickname, userId, publicKey, avatar, isAdmin, hasLocalKeys } = authState;

                // Channel store selectors
                const setPublicChannels = useChannelStore(state => state.setPublicChannels);
                const setUserChannels = useChannelStore(state => state.setUserChannels);
                const setLoadingState = useChannelStore(state => state.setLoadingState);
                const prefetchUserMetadata = useChannelStore(state => state.prefetchUserMetadata);
                const localChannelsFromStore = useChannelStore(state => state.localChannels);

                // Use store methods directly from outer scope where already selected

                // Define selectedChannelInfo before using it
                const selectedChannelInfo = selectedChannel ? localChannelsFromStore.find(c => c.id === selectedChannel) ?? null : null;

                // Initialize channel data hook (V2 version) first to get handlers
                const channelDataV2 = useChannelDataV2({
                    isAuthenticated,
                    publicKey,
                    currentChannel: selectedChannel,
                    autoSwitchOnNewMessage,
                    onChannelSelect: setSelectedChannel,
                    onUnreadUpdate: (channelId: string, count: number) => {
                        setUnreadCounts(prev => {
                            const newCounts = new Map(prev);
                            const currentCount = newCounts.get(channelId) || 0;
                            newCounts.set(channelId, currentCount + count);
                            return newCounts;
                        });
                    },
                    setPublicChannels,
                    setUserChannels,
                    setLoadingState: setLoadingState,
                    prefetchUserMetadata,
                });

                // Initialize global NATS client for connection management with event handlers
                const {
                    connected,
                    channels: natsChannels,
                    messages,
                    subscribeToChannel,
                    publishMessage
                } = useGlobalNatsClient({
                    pocketbase: pb,
                    enableNkeysAuth: true,
                    onChannelEvent: channelDataV2.handleChannelEvent,
                    onNewMessage: (channelId: string, message: any) => {
                        // Convert the message format to match what useChannelDataV2 expects
                        const adaptedMessage = {
                            channel: channelId,
                            nickname: message.nickname || 'Anonymous',
                            content: message.content,
                            timestamp: message.timestamp || new Date().toISOString(),
                            id: message.id,
                            pubkey: message.pubkey || null,
                            messageType: message.messageType || 'text'
                        };
                        console.log(`[Dashboard] NATS new message received: channelId=${channelId}, message=`, message);
                        channelDataV2.handleNewMessage(adaptedMessage);
                    },
                    onChannelRefreshNeeded: channelDataV2.refreshChannelData,
                    onChannelShouldSubscribe: (channelId: string) => {
                        console.log(`[Dashboard] Should subscribe to channel: ${channelId}`);
                        subscribeToChannel(channelId).catch(err => {
                            logger.error(`[Dashboard] Failed to auto-subscribe to channel ${channelId}:`, err);
                        });
                    }
                });

                // Determine canSend logic:
                // - Authenticated users: can always send via API
                // - Guest users: need NATS connection to send
                const canSend = isAuthenticated || connected;

                // Debug NATS connection and subscription status
                console.log(`[Dashboard] NATS Status: connected=${connected}, natsChannels=${natsChannels.length}, messages.size=${messages.size}`);

                // Create a simple loadMoreMessages function as placeholder
                const onLoadMoreMessages = async (channelId: string, offset: number, limit: number) => {
                    // For now, return empty array - this can be implemented properly later
                    logger.log(`[Dashboard] Load more messages requested for ${channelId}, offset: ${offset}, limit: ${limit}`);
                    return [];
                };

                // Effects for channel subscription and unread management
                useEffect(() => {
                    if (selectedChannel) {
                        console.log(`[Dashboard] Subscribing to channel: ${selectedChannel} (connected=${connected})`);
                        // Skip subscription for special system channels
                        if (selectedChannel !== 'saved-messages') {
                            subscribeToChannel(selectedChannel).then(() => {
                                console.log(`[Dashboard] Successfully subscribed to channel: ${selectedChannel}`);
                            }).catch(err => {
                                console.error(`[Dashboard] Failed to subscribe to channel ${selectedChannel}:`, err);
                            });
                        } else {
                            console.log(`[Dashboard] Skipping subscription for system channel: ${selectedChannel}`);
                        }

                        // Mark channel as read when selected
                        setUnreadCounts(prev => {
                            const next = new Map(prev);
                            next.set(selectedChannel, 0);
                            return next;
                        });
                        // Store the current timestamp as last read
                        setLastReadTimestamp(prev => {
                            const next = new Map(prev);
                            next.set(selectedChannel, new Date().toISOString());
                            return next;
                        });
                    } else {
                        console.log(`[Dashboard] No selected channel to subscribe`);
                    }
                }, [selectedChannel, subscribeToChannel, setLastReadTimestamp, setUnreadCounts]);

                // Additional effect to handle clearing unread counts when already in a channel
                useEffect(() => {
                    if (selectedChannel) {
                        // Clear unread count for the selected channel immediately
                        setUnreadCounts(prev => {
                            const next = new Map(prev);
                            next.set(selectedChannel, 0);
                            return next;
                        });

                        // Update last read timestamp even if not connected yet
                        setLastReadTimestamp(prev => {
                            const next = new Map(prev);
                            next.set(selectedChannel, new Date().toISOString());
                            return next;
                        });
                    }
                }, [selectedChannel, setLastReadTimestamp, setUnreadCounts]);

                // Initialize channel actions hook
                const channelActions = useChannelActions({
                    isAuthenticated,
                    publicKey,
                    nickname,
                    selectedChannel,
                    selectedChannelInfo,
                    publishMessage,
                    setSelectedChannel,
                    refreshAllChannelData: channelDataV2.refreshChannelData,
                    setErrorMessage,
                    setMessageInput
                });

                // UI State and handlers
                const showRegisterDialog = !isAuthenticated && !isGuest;
                const handleToggleAutoSwitch = useCallback(() => {
                    const next = !autoSwitchOnNewMessage;
                    logger.log(`[Dashboard] Toggling auto-switch from ${autoSwitchOnNewMessage} to ${next}`);
                    toggleAutoSwitch();
                    if (typeof window !== "undefined") {
                        const stored = window.localStorage.getItem('litechat-auto-switch');
                        logger.log(`[Dashboard] Stored value in localStorage: ${stored}`);
                        logger.log(`[Dashboard] Auto-switch on new message: ${next ? 'enabled' : 'disabled'}`);
                    }
                }, [autoSwitchOnNewMessage, toggleAutoSwitch]);

                // Push notifications
                const {
                    isSupported: isPushSupported,
                    isSubscribedTo,
                    subscribe: subscribePush,
                    unsubscribe: unsubscribePush,
                    isLoading: isPushLoading
                } = usePushNotifications();

                const navItems = [
                    { href: "/", label: "Chat", icon: LayoutDashboard },
                    { href: "/nats", label: "NATS Settings", icon: Server },
                ];

                // Navigation and auth handlers
                const handleCopyPrivateKey = async () => {
                    const privateKey = getPrivateKey();
                    if (!privateKey) {
                        alert("❌ Private key not found");
                        return;
                    }

                    try {
                        await navigator.clipboard.writeText(privateKey);
                        setCopySuccess(true);
                        setTimeout(() => setCopySuccess(false), 2000);
                    } catch {
                        alert("❌ Failed to copy private key. Please try downloading instead.");
                    }
                };

                const handleDownloadPrivateKey = () => {
                    const privateKey = getPrivateKey();
                    if (!privateKey) {
                        alert("❌ Private key not found");
                        return;
                    }

                    const blob = new Blob([privateKey], { type: "text/plain" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `NiteChat-private-key-${nickname}.txt`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                };

                // Channel management handlers
                const openBotDialog = async (channel: Channel) => {
                    setBotManageChannel(channel);
                    setBotDialogOpen(true);
                    setContextMenu(null);
                    await fetchBots(channel.id);
                };

                const openMemberDialog = (channel: Channel) => {
                    setManageMemberChannel(channel);
                    setMemberDialogOpen(true);
                    setContextMenu(null);
                };

                const fetchBots = async (channelId: string) => {
                    try {
                        const response = await fetch(`/api/channels/${channelId}/bots`);
                        if (response.ok) {
                            const data = await response.json();
                            setBots(data);
                        }
                    } catch (err) {
                        logger.error("Failed to fetch bots:", err);
                    }
                };

                const handleCreateBot = async () => {
                    if (!newBotName.trim() || !botManageChannel) {
                        setBotError("Bot name is required");
                        return;
                    }

                    setBotError("");
                    try {
                        const response = await fetch(`/api/channels/${botManageChannel.id}/bots`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                name: newBotName.trim(),
                                description: newBotDescription.trim(),
                            }),
                        });

                        if (response.ok) {
                            setNewBotName("");
                            setNewBotDescription("");
                            await fetchBots(botManageChannel.id);
                        } else {
                            const error = await response.json();
                            setBotError(error.message || "Failed to create bot");
                        }
                    } catch (err) {
                        setBotError("Failed to create bot");
                        logger.error("Failed to create bot:", err);
                    }
                };

                const handleDeleteBot = async (botId: string) => {
                    if (!botManageChannel) return;

                    try {
                        const response = await fetch(`/api/bots/${botId}`, {
                            method: "DELETE",
                        });

                        if (response.ok) {
                            await fetchBots(botManageChannel.id);
                        }
                    } catch (err) {
                        logger.error("Failed to delete bot:", err);
                    }
                };

                const handleToggleBot = async (botId: string, enabled: boolean) => {
                    if (!botManageChannel) return;

                    try {
                        const response = await fetch(`/api/bots/${botId}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ enabled }),
                        });

                        if (response.ok) {
                            await fetchBots(botManageChannel.id);
                        }
                    } catch (err) {
                        logger.error("Failed to toggle bot:", err);
                    }
                };

                const handleRegenerateToken = async (botId: string) => {
                    if (!botManageChannel) return;

                    try {
                        const response = await fetch(`/api/bots/${botId}/regenerate-token`, {
                            method: "POST",
                        });

                        if (response.ok) {
                            await fetchBots(botManageChannel.id);
                        }
                    } catch (err) {
                        logger.error("Failed to regenerate token:", err);
                    }
                };

                const copyToClipboard = (text: string) => {
                    navigator.clipboard.writeText(text);
                };

                // File upload handler
                const uploadFiles = async (files: File[]) => {
                    const channelInfo = selectedChannel ? localChannelsFromStore.find(c => c.id === selectedChannel) : null;
                    const canUpload = isAuthenticated || channelInfo?.allow_guest_uploads;
                    if (!selectedChannel || !nickname || !canUpload) return;

                    for (const file of files) {
                        try {
                            await channelActions.handleUploadFile(file, selectedChannel, {
                                setUploadingFiles
                            });
                        } catch (err) {
                            logger.error("Error uploading file:", err);
                        }
                    }
                };

                // Dialog handlers
                const openDeleteDialog = (channel: Channel) => {
                    setChannelToDelete(channel);
                    setDeleteChannelDialogOpen(true);
                };

                const openLeaveDialog = (channel: Channel) => {
                    setChannelToLeave(channel);
                    setLeaveChannelDialogOpen(true);
                };

                const openEditDialog = (channel: Channel) => {
                    setEditChannelId(channel.id);
                    setEditChannelDescription(channel.description);
                    setEditPersistMessages(channel.persist_messages);
                    setEditChannelDialogOpen(true);
                };

                const openEditMessageDialog = () => {
                    if (!messageContextMenu) return;
                    setEditingMessage(messageContextMenu.message);
                    setEditMessageContent(messageContextMenu.message.content);
                    setEditMessageDialogOpen(true);
                    setMessageContextMenu(null);
                };

                const handleDeleteMessage = (message: DashboardMessage) => {
                    channelActions.handleDeleteMessage(message.id, {
                        setMessageContextMenu
                    });
                };

                const handleEditMessage = () => {
                    if (!editingMessage || !editMessageContent.trim()) return;
                    channelActions.handleEditMessage(editingMessage.id, editMessageContent.trim(), {
                        setEditMessageDialogOpen,
                        setEditingMessage,
                        setEditMessageContent
                    });
                };

                // Channel reordering
                const handleChannelsReorder = useCallback((newChannels: Partial<UserChannel>[]) => {
                    // Convert partial channels to full UserChannel by filling missing properties with defaults
                    const fullChannels: UserChannel[] = newChannels.map(channel => ({
                        id: channel.id || '',
                        name: channel.name || '',
                        description: channel.description || '',
                        type: channel.type || 'public',
                        is_private: channel.is_private || false,
                        persist_messages: channel.persist_messages || false,
                        message_count: channel.message_count || 0,
                        allow_guest_messages: channel.allow_guest_messages || false,
                        allow_guest_uploads: channel.allow_guest_uploads || false,
                        max_members: channel.max_members || 1000,
                        sort_order: channel.sort_order || 0,
                        role: channel.role || 'member',
                        member_id: channel.member_id || '',
                        created: channel.created || new Date().toISOString(),
                        updated: channel.updated || new Date().toISOString(),
                        target_user: channel.target_user || undefined
                    }));
                    setUserChannels(fullChannels);
                }, [setUserChannels]);

                // Computed values
                const currentMessages = selectedChannel ? messages.get(selectedChannel) || [] : [];
                console.log(`[Dashboard] Computing currentMessages: selectedChannel=${selectedChannel}, messages.size=${messages.size}, currentMessages.length=${currentMessages.length}`);
                const totalMessages = Array.from(messages.values()).reduce((sum, msgs) => sum + msgs.length, 0);
                const activeUsers = new Set(
                    Array.from(messages.values()).flat().map(msg => msg.nickname)
                ).size;
                const isSavedMessages = selectedChannelInfo?.type === 'owner' || selectedChannel === "saved-messages";
                const isDiscover = selectedChannel === "discover";

                const headerTitle = isDiscover
                    ? "Discover Channels"
                    : selectedChannel === "saved-messages"
                    ? "Saved Messages"
                    : (selectedChannelInfo?.name || selectedChannel || "Select a channel");
                const headerDescription = isDiscover
                    ? "Find and join public channels"
                    : selectedChannel === "saved-messages"
                    ? "View and manage your saved messages"
                    : (selectedChannelInfo?.description || (!selectedChannel ? "Choose a channel from the left sidebar" : ""));
                const messagePlaceholder = isSavedMessages
                    ? "Save a message to yourself"
                    : selectedChannelInfo
                        ? `Message #${selectedChannelInfo.name}`
                        : selectedChannel
                            ? `Message #${selectedChannel}`
                            : "Select a channel to start chatting";

                const sidebarFooterProps = {
                    isSettingsOpen,
                    setIsSettingsOpen,
                    isExportKeyOpen,
                    setIsExportKeyOpen,
                    showPrivateKey,
                    setShowPrivateKey,
                    copySuccess,
                    showRegisterDialog,
                    nickname,
                    avatar,
                    isAuthenticated,
                    isAdmin,
                    userId,
                    hasLocalKeys,
                    connected,
                    selectedChannel,
                    selectedChannelInfo: selectedChannelInfo as Channel | null,
                    isPushSupported,
                    isSubscribedTo,
                    subscribePush,
                    unsubscribePush,
                    isPushLoading,
                    location,
                    refreshAuth: authState.refreshAuth,
                    logout: authState.logout,
                    getPrivateKey,
                    handleCopyPrivateKey,
                    handleDownloadPrivateKey,
                    navItems,
                    updateAvatar: (avatar: string | null) => authState.updateAvatar(avatar || ''),
                    autoSwitchOnNewMessage,
                    toggleAutoSwitch: handleToggleAutoSwitch
                };

                // Wrap with FileUploadManager
                return (
                    <FileUploadManager
                        isAuthenticated={isAuthenticated}
                        selectedChannel={selectedChannel}
                        selectedChannelInfo={selectedChannelInfo || null}
                        onUploadFiles={uploadFiles}
                    >
                        {({ isDragging, fileInputRef, onDragEnter, onDragLeave, onDragOver, onDrop, onFileSelect }) => (
                            <ContextMenuManager
                                channelContextMenu={contextMenu}
                                messageContextMenu={messageContextMenu}
                                setChannelContextMenu={setContextMenu}
                                setMessageContextMenu={setMessageContextMenu}
                                localChannels={localChannels}
                                selectedChannel={selectedChannel}
                                onEditDialog={openEditDialog}
                                onBotDialog={openBotDialog}
                                onMemberDialog={openMemberDialog}
                                onDeleteDialog={openDeleteDialog}
                                onLeaveDialog={openLeaveDialog}
                                onEditMessageDialog={openEditMessageDialog}
                                onDeleteMessage={handleDeleteMessage}
                                isPushSupported={isPushSupported}
                                isSubscribedTo={isSubscribedTo}
                                subscribePush={subscribePush}
                                unsubscribePush={unsubscribePush}
                                isPushLoading={isPushLoading}
                                isAdmin={isAdmin}
                                nickname={nickname}
                            >
                                {({ onChannelContextMenu, onMessageContextMenu }) => (
                                    <ChatLayout
                                        mobileMenuOpen={mobileMenuOpen}
                                        onCloseMobileMenu={() => setMobileMenuOpen(false)}
                                        sidebarProps={{
                                            isAdmin,
                                            channelDialogOpen,
                                            setChannelDialogOpen,
                                            newChannelName,
                                            setNewChannelName,
                                            newChannelDescription,
                                            setNewChannelDescription,
                                            persistMessages,
                                            setPersistMessages,
                                            maxAge,
                                            setMaxAge,
                                            maxMsgs,
                                            setMaxMsgs,
                                            errorMessage,
                                            setErrorMessage,
                                            onCreateChannel: async () => {
                                                await channelActions.handleCreateChannel(
                                                    newChannelName,
                                                    newChannelDescription,
                                                    persistMessages,
                                                    maxAge,
                                                    maxMsgs,
                                                    {
                                                        setNewChannelName,
                                                        setNewChannelDescription,
                                                        setPersistMessages,
                                                        setMaxAge,
                                                        setMaxMsgs,
                                                        setChannelDialogOpen
                                                    }
                                                );
                                            },
                                            deleteChannelDialogOpen,
                                            setDeleteChannelDialogOpen,
                                            channelToDelete,
                                            onDeleteChannel: async () => {
                                                await channelActions.handleDeleteChannel(channelToDelete!, {
                                                    setDeleteChannelDialogOpen,
                                                    setChannelToDelete
                                                });
                                            },
                                            onCancelDeleteChannel: () => {
                                                setDeleteChannelDialogOpen(false);
                                                setChannelToDelete(null);
                                            },
                                            leaveChannelDialogOpen,
                                            setLeaveChannelDialogOpen,
                                            channelToLeave,
                                            onLeaveChannel: async () => {
                                                await channelActions.handleLeaveChannel(channelToLeave!, {
                                                    setLeaveChannelDialogOpen,
                                                    setChannelToLeave
                                                });
                                            },
                                            onCancelLeaveChannel: () => {
                                                setLeaveChannelDialogOpen(false);
                                                setChannelToLeave(null);
                                            },
                                            memberDialogOpen,
                                            setMemberDialogOpen,
                                            manageMemberChannel,
                                            botDialogOpen,
                                            setBotDialogOpen,
                                            botManageChannel,
                                            bots,
                                            createBotDialogOpen,
                                            setCreateBotDialogOpen,
                                            newBotName,
                                            setNewBotName,
                                            newBotDescription,
                                            setNewBotDescription,
                                            botError,
                                            setBotError,
                                            onCreateBot: handleCreateBot,
                                            onDeleteBot: handleDeleteBot,
                                            onToggleBot: handleToggleBot,
                                            onRegenerateToken: handleRegenerateToken,
                                            copyToClipboard,
                                            editMessageDialogOpen,
                                            setEditMessageDialogOpen,
                                            editMessageContent,
                                            setEditMessageContent,
                                            onEditMessage: handleEditMessage,
                                            editChannelDialogOpen,
                                            setEditChannelDialogOpen,
                                            editChannelId,
                                            editChannelDescription,
                                            setEditChannelDescription,
                                            editPersistMessages,
                                            setEditPersistMessages,
                                            onUpdateChannel: async () => {
                                                await channelActions.handleUpdateChannel(
                                                    editChannelId!,
                                                    editChannelDescription,
                                                    editPersistMessages,
                                                    {
                                                        setEditChannelId,
                                                        setEditChannelDescription,
                                                        setEditPersistMessages,
                                                        setEditChannelDialogOpen
                                                    }
                                                );
                                            },
                                            channels: localChannelsFromStore,
                                            selectedChannel,
                                            onSelectChannel: setSelectedChannel,
                                            onChannelJoined: channelDataV2.refreshChannelData,
                                            onContextMenu: onChannelContextMenu,
                                            unreadCounts,
                                            isSubscribedTo,
                                            sidebarFooterProps,
                                            enableUserSorting,
                                            userChannels: useChannelStore(state => state.userChannels),
                                            isLoadingUserChannels: useChannelStore(state => state.isLoadingUserChannels),
                                            onChannelsReorder: handleChannelsReorder,
                                            isAuthenticated
                                        }}
                                        headerProps={{
                                            onMobileMenuClick: () => setMobileMenuOpen(true),
                                            title: headerTitle,
                                            description: headerDescription,
                                            selectedChannelInfo: selectedChannelInfo as Channel | null,
                                            showServerStats,
                                            onToggleServerStats: () => setShowServerStats(!showServerStats)
                                        }}
                                        chatAreaProps={{
                                            isDragging,
                                            selectedChannel,
                                            isAuthenticated,
                                            selectedChannelInfo: selectedChannelInfo as Channel | null,
                                            onDragEnter: onDragEnter as (e: React.DragEvent) => void,
                                            onDragLeave: onDragLeave as (e: React.DragEvent) => void,
                                            onDragOver: onDragOver as (e: React.DragEvent) => void,
                                            onDrop: onDrop as (e: React.DragEvent) => void,
                                            currentMessages,
                                            uploadingFiles,
                                            userMetadataMap,
                                            onMessageContextMenu: onMessageContextMenu,
                                            fileInputRef,
                                            onFileSelect,
                                            onSendMessage: (e) => channelActions.handleSendMessage(e, messageInput),
                                            messageInput,
                                            onMessageInputChange: setMessageInput,
                                            messagePlaceholder,
                                            connected,
                                            canSend,
                                            nickname,
                                            onLoadMoreMessages
                                        }}
                                        statsProps={{
                                            open: showServerStats,
                                            onClose: () => setShowServerStats(false),
                                            totalMessages,
                                            currentChannelMessages: currentMessages.length,
                                            activeUsers,
                                            connected
                                        }}
                                        contextMenus={null} // Handled by ContextMenuManager
                                    />
                                )}
                            </ContextMenuManager>
                        )}
                    </FileUploadManager>
                );
            }}
        </DashboardShell>
    );
}
