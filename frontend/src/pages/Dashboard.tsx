import { useCallback, useEffect } from "react";
import { useLocation } from "react-router-dom";

import { usePushNotifications } from "@/hooks/usePushNotifications";
import { logger } from "@/lib/logger";
import { useDashboardStore } from "@/store/dashboardStore";
import { getPrivateKey } from "@/lib/crypto";
import { LayoutDashboard, Server } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";

// New modular components and hooks
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import ChatLayout from "@/components/dashboard/ChatLayout";
import FileUploadManager from "@/components/dashboard/FileUploadManager";
import ContextMenuManager from "@/components/dashboard/ContextMenuManager";
import { useChannelData } from "@/hooks/useChannelData";
import { useChannelActions } from "@/hooks/useChannelActions";
import { useNatsVirtualLoader } from "@/hooks/useNatsVirtualLoader";
import { useChannelTypeInfo } from "@/hooks/useChannelTypeInfo";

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
        channelTypeCache,
        setChannelTypeCache,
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
        setUserMetadataMap,
        mobileMenuOpen,
        setMobileMenuOpen,
        localChannels,
        setLocalChannels,
        userChannels,
        setUserChannels,
        isLoadingUserChannels,
        setIsLoadingUserChannels,
        enableUserSorting,
        setEnableUserSorting,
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

                // Initialize channel data hook
                const channelData = useChannelData({
                    isAuthenticated,
                    publicKey,
                    selectedChannel,
                    autoSwitchOnNewMessage,
                    setSelectedChannel,
                    setUnreadCounts,
                    setLastReadTimestamp,
                    setUserMetadataMap,
                    setLocalChannels,
                    setUserChannels,
                    setEnableUserSorting,
                    setIsLoadingUserChannels
                });

                // Revert to the original logic for now
                const selectedChannelInfo = selectedChannel ? localChannels.find(c => c.id === selectedChannel) ?? null : null;

                // Initialize virtual message loader
                const virtualLoader = useNatsVirtualLoader({ channels: localChannels });

                // Initialize channel actions hook
                const channelActions = useChannelActions({
                    isAuthenticated,
                    publicKey,
                    nickname,
                    selectedChannel,
                    selectedChannelInfo,
                    publishMessage: channelData.publishMessage,
                    setSelectedChannel,
                    refreshAllChannelData: channelData.refreshAllChannelData,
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

                // Handle DM creation - auto-switch to the new DM channel
                const handleDMCreated = useCallback(async (dm: any) => {
                    logger.log('[Dashboard] DM created:', dm);

                    // Cache the DM type information to avoid API calls
                    if (dm.id) {
                        const dmTypeInfo = {
                            uiType: 'dm' as ChannelType,
                            apiType: 'conversation' as ExplicitChannelType
                        };

                        logger.log('[Dashboard] Caching DM type info:', dm.id, dmTypeInfo);

                        setChannelTypeCache((prev) => {
                            const newCache = new Map(prev);
                            newCache.set(dm.id, dmTypeInfo);
                            return newCache;
                        });

                        // Wait a bit for backend to finish processing the DM
                        await new Promise(resolve => setTimeout(resolve, 1500));

                        logger.log('[Dashboard] Switching to DM channel after delay:', dm.id);
                        setSelectedChannel(dm.id);

                        // Refresh channel data after switching
                        await channelData.refreshAllChannelData();
                    }
                }, [setSelectedChannel, setChannelTypeCache, channelData.refreshAllChannelData]);

                // Use backend API to get channel type info instead of frontend inference
                const channelTypeInfo = useChannelTypeInfo({
                    selectedChannel,
                    isAuthenticated,
                });

                // Debug: Log channel type changes (simplified)
                useEffect(() => {
                    if (selectedChannel) {
                        logger.log('[Dashboard] Selected channel:', selectedChannel, {
                            uiType: channelTypeInfo.uiType,
                            apiType: channelTypeInfo.apiType,
                            isLoading: channelTypeInfo.isLoading
                        });
                    }
                }, [selectedChannel, channelTypeInfo.uiType, channelTypeInfo.apiType, channelTypeInfo.isLoading]);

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
                    const channelInfo = selectedChannel ? localChannels.find(c => c.id === selectedChannel) : null;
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
                const handleChannelsReorder = useCallback((newChannels: any[]) => {
                    setUserChannels(newChannels);
                }, [setUserChannels]);

                // Computed values
                const currentMessages = selectedChannel ? channelData.messages.get(selectedChannel) || [] : [];
                const totalMessages = Array.from(channelData.messages.values()).reduce((sum, msgs) => sum + msgs.length, 0);
                const activeUsers = new Set(
                    Array.from(channelData.messages.values()).flat().map(msg => msg.nickname)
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
                    connected: channelData.connected,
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
                    updateAvatar: authState.updateAvatar,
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
                                            channels: channelData.channels,
                                            selectedChannel,
                                            onSelectChannel: setSelectedChannel,
                                            onChannelJoined: channelData.refreshAllChannelData,
                                            onContextMenu: onChannelContextMenu,
                                            unreadCounts,
                                            isSubscribedTo,
                                            sidebarFooterProps,
                                            enableUserSorting,
                                            userChannels,
                                            isLoadingUserChannels,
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
                                            onDragEnter: onDragEnter as any,
                                            onDragLeave: onDragLeave as any,
                                            onDragOver: onDragOver as any,
                                            onDrop: onDrop as any,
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
                                            connected: channelData.connected,
                                            nickname,
                                            onLoadMoreMessages: virtualLoader.loadMoreMessages
                                        }}
                                        statsProps={{
                                            open: showServerStats,
                                            onClose: () => setShowServerStats(false),
                                            totalMessages,
                                            currentChannelMessages: currentMessages.length,
                                            activeUsers,
                                            connected: channelData.connected
                                        }}
                                        contextMenus={null} // Handled by ContextMenuManager
                                        onDMCreated={handleDMCreated}
                                        selectedChannelType={channelTypeInfo.uiType}
                                        selectedChannelApiType={channelTypeInfo.apiType}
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