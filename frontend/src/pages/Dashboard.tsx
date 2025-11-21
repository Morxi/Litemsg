import ChannelHeader from "@/components/dashboard/ChannelHeader";
import ChannelSidebar from "@/components/dashboard/ChannelSidebar";
import ChatArea from "@/components/dashboard/ChatArea";
import ChannelContextMenu from "@/components/dashboard/ChannelContextMenu";
import MessageContextMenu from "@/components/dashboard/MessageContextMenu";
import StatsSidebar from "@/components/dashboard/StatsSidebar";
import { useCryptoAuth } from "@/hooks/use-crypto-auth";
import { useNatsClient, type Channel, type ChannelEvent } from "@/hooks/useNatsClient";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { useUserMetadata } from "@/hooks/useUserMetadata";
import { createChannel as apiCreateChannel, deleteChannel as apiDeleteChannel, deleteMessage as apiDeleteMessage, editMessage as apiEditMessage, leaveChannel, sendMessage as apiSendMessage, updateChannel as apiUpdateChannel, uploadFile as apiUploadFile, getUserChannels, getPublicChannels, type UserChannel } from "@/lib/api";
import { getPrivateKey } from "@/lib/crypto";
import { signChatMessage } from "@/lib/message";
import { LayoutDashboard, Server } from "lucide-react";
import { useEffect, useRef, useState, useCallback, type RefObject } from "react";
import { useLocation } from "react-router-dom";

import type { AttachmentMeta, AttachmentPayload, BotConfig, Message } from "@/components/dashboard/types";

export default function Dashboard() {
    const {
        isAuthenticated,
        isGuest,
        isAdmin,
        nickname,
        userId,
        publicKey,
        avatar,
        isLoading,
        logout,
        hasLocalKeys,
        refreshAuth,
        updateAvatar
    } = useCryptoAuth();
    const { getUserMetadata, prefetchUsers } = useUserMetadata();
    const location = useLocation();

    // Settings & User Info State
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isExportKeyOpen, setIsExportKeyOpen] = useState(false);
    const [showPrivateKey, setShowPrivateKey] = useState(false);
    const [copySuccess, setCopySuccess] = useState(false);
    const [autoSwitchOnNewMessage, setAutoSwitchOnNewMessage] = useState(() => {
        // Load from localStorage
        const saved = localStorage.getItem('litechat-auto-switch');
        const defaultValue = saved !== null ? JSON.parse(saved) : true; // Default to true
        console.log(`[Dashboard] Initializing auto-switch: saved=${saved}, defaultValue=${defaultValue}`);
        return defaultValue;
    });

    // Toggle auto-switch setting
    const toggleAutoSwitch = useCallback(() => {
        const currentValue = autoSwitchOnNewMessage;
        const newValue = !currentValue;
        console.log(`[Dashboard] Toggling auto-switch from ${currentValue} to ${newValue}`);

        setAutoSwitchOnNewMessage(newValue);
        localStorage.setItem('litechat-auto-switch', JSON.stringify(newValue));

        // Verify the storage
        const stored = localStorage.getItem('litechat-auto-switch');
        console.log(`[Dashboard] Stored value in localStorage: ${stored}`);
        console.log(`[Dashboard] Auto-switch on new message: ${newValue ? 'enabled' : 'disabled'}`);
    }, [autoSwitchOnNewMessage]);
    const showRegisterDialog = !isAuthenticated && !isGuest;

    const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
    const [messageInput, setMessageInput] = useState("");
    const [channelDialogOpen, setChannelDialogOpen] = useState(false);
    const [editChannelDialogOpen, setEditChannelDialogOpen] = useState(false);
    const [newChannelName, setNewChannelName] = useState("");
    const [newChannelDescription, setNewChannelDescription] = useState("");
    const [persistMessages, setPersistMessages] = useState(true);
    const [maxAge, setMaxAge] = useState(7); // in days
    const [maxMsgs, setMaxMsgs] = useState(1000);
    const [editChannelId, setEditChannelId] = useState<string | null>(null);
    const [editChannelDescription, setEditChannelDescription] = useState("");
    const [editPersistMessages, setEditPersistMessages] = useState(true);
    const [errorMessage, setErrorMessage] = useState("");
    const [showServerStats, setShowServerStats] = useState(false);
    const [deleteChannelDialogOpen, setDeleteChannelDialogOpen] = useState(false);
    const [channelToDelete, setChannelToDelete] = useState<Channel | null>(null);
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number; channel: Channel } | null>(null);
    const [botDialogOpen, setBotDialogOpen] = useState(false);
    const [createBotDialogOpen, setCreateBotDialogOpen] = useState(false);
    const [botManageChannel, setBotManageChannel] = useState<Channel | null>(null);
    const [bots, setBots] = useState<BotConfig[]>([]);
    const [newBotName, setNewBotName] = useState("");
    const [newBotDescription, setNewBotDescription] = useState("");
    const [botError, setBotError] = useState("");
    const [isDragging, setIsDragging] = useState(false);
    const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
    const [messageContextMenu, setMessageContextMenu] = useState<{ x: number; y: number; message: Message } | null>(null);
    const [editMessageDialogOpen, setEditMessageDialogOpen] = useState(false);
    const [editingMessage, setEditingMessage] = useState<Message | null>(null);
    const [editMessageContent, setEditMessageContent] = useState("");
    const [unreadCounts, setUnreadCounts] = useState<Map<string, number>>(new Map());
    const [lastReadTimestamp, setLastReadTimestamp] = useState<Map<string, string>>(new Map());
    const [userMetadataMap, setUserMetadataMap] = useState<Map<string, { is_admin: boolean; avatar?: string | null; id?: string }>>(new Map());
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    // Channel data state
    const [localChannels, setLocalChannels] = useState<Channel[]>([]);

    // User channel sorting state
    const [userChannels, setUserChannels] = useState<UserChannel[]>([]);
    const [isLoadingUserChannels, setIsLoadingUserChannels] = useState(false);
    const [enableUserSorting, setEnableUserSorting] = useState(false);
    const contextMenuRef = useRef<HTMLDivElement>(null);
    const messageContextMenuRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Member Management State
    const [memberDialogOpen, setMemberDialogOpen] = useState(false);
    const [manageMemberChannel, setManageMemberChannel] = useState<Channel | null>(null);

    // Load channels - different logic for authenticated vs guest users
    const refreshAllChannelData = useCallback(async () => {
        try {
            setIsLoadingUserChannels(true);

            if (isAuthenticated && publicKey) {
                // Authenticated user: get complete user channel information
                const response = await getUserChannels(publicKey);
                const userChannelsData = response.channels;

                // Convert UserChannel to Channel format for NATS client
                const channelsForNats: Channel[] = userChannelsData.map(uc => ({
                    id: uc.id,
                    name: uc.name,
                    description: uc.description,
                    createdAt: uc.created || '',
                    created: uc.created || '',
                    updated: uc.updated || '',
                    max_members: uc.max_members || 1000,
                    is_private: uc.is_private || false,
                    type: uc.type as 'public' | 'dm' | 'owner' || 'public',
                    persist_messages: uc.persist_messages,
                    allow_guest_messages: uc.allow_guest_messages,
                    allow_guest_uploads: uc.allow_guest_uploads,
                    message_count: uc.message_count,
                    role: (uc.role as 'owner' | 'admin' | 'member') || 'member',
                    sort_order: uc.sort_order,
                    target_user: uc.target_user ? {
                        id: uc.target_user.id,
                        nickname: uc.target_user.nickname,
                        avatar: uc.target_user.avatar
                    } : undefined
                }));

                console.log('[Dashboard] Loaded user channels');

                // Update both local state and NATS client state
                setLocalChannels(channelsForNats); // Use Channel[] format for consistency
                setChannelList(channelsForNats); // Update NATS client with correct type
                setUserChannels(userChannelsData);
                setEnableUserSorting(true);
            } else {
                // Guest user: only get public channels
                const publicChannelsData = await getPublicChannels();

                // Convert PublicChannel to Channel format
                const channelsForNats: Channel[] = publicChannelsData.map(channel => ({
                    id: channel.id,
                    name: channel.name,
                    description: channel.description,
                    sort_order: 0,
                    type: 'public' as const,
                    is_private: false,
                    created: channel.created,
                    updated: channel.updated,
                    createdAt: channel.created,
                    persist_messages: channel.persist_messages,
                    allow_guest_messages: channel.allow_guest_messages,
                    allow_guest_uploads: channel.allow_guest_uploads,
                    message_count: channel.message_count,
                    max_members: 1000, // Default value
                }));

                // Update both local state and NATS client state
                setLocalChannels(channelsForNats); // Use Channel[] format for consistency
                setChannelList(channelsForNats); // Update NATS client
                setUserChannels([]); // Empty for guests
                setEnableUserSorting(false); // No sorting for guests
            }

        } catch (error) {
            console.error('Failed to refresh channel data:', error);
            setLocalChannels([]);
            setChannelList([]); // Update NATS client
            setUserChannels([]);
            setEnableUserSorting(false);
        } finally {
            setIsLoadingUserChannels(false);
        }
    }, [isAuthenticated, publicKey]);

    // Load channels when auth state changes
    useEffect(() => {
        refreshAllChannelData();
    }, [refreshAllChannelData]);

    // Handle channel events from NATS
    const handleChannelEvent = useCallback((event: ChannelEvent) => {
        console.log('[Dashboard] Channel event received:', event);

        // When a new channel is created, refresh the channel list
        if (event.type === 'created') {
            console.log('[Dashboard] New channel created, refreshing list...');
            refreshAllChannelData();
        }
    }, [refreshAllChannelData]);

    // Handle new messages and auto-switch to channel
    const handleNewMessage = useCallback((channelId: string, message: any) => {
        console.log(`[Dashboard] New message in channel ${channelId} from ${message.nickname}:`, message.content);
        console.log(`[Dashboard] Auto-switch enabled: ${autoSwitchOnNewMessage}`);

        // Don't process messages from current user for unread counts
        if (message.pubkey !== publicKey) {
            // Only increment unread count if not currently viewing this channel
            // OR if viewing the channel but page doesn't have focus
            if (selectedChannel !== channelId || !document.hasFocus()) {
                setUnreadCounts(prev => {
                    const newCounts = new Map(prev);
                    const currentCount = newCounts.get(channelId) || 0;
                    newCounts.set(channelId, currentCount + 1);
                    return newCounts;
                });
            }
        }

        // Check if auto-switch is enabled
        if (!autoSwitchOnNewMessage) {
            console.log(`[Dashboard] Auto-switch is disabled, skipping auto-switch logic`);
            return;
        }

        // Don't switch if the message is from the current user
        if (message.pubkey === publicKey) {
            return;
        }

        // Auto-switch logic: only switch if user is not currently in an active channel
        // or if the message is a DM (higher priority)
        const selectedIsSaved = selectedChannel ? (localChannels.find(ch => ch.id === selectedChannel)?.type === 'owner') : false;
        const shouldAutoSwitch = !selectedChannel || selectedIsSaved ||
            (selectedChannel === channelId && !document.hasFocus()); // if same channel but user not focused

        // Higher priority for DM messages
        const isDMChannel = localChannels.find(ch => ch.id === channelId && ch.type === 'dm');
        const isHighPriority = isDMChannel;

        console.log(`[Dashboard] Auto-switch conditions: shouldAutoSwitch=${shouldAutoSwitch}, isHighPriority=${isHighPriority}, selectedChannel=${selectedChannel}, channelId=${channelId}`);

        if (shouldAutoSwitch && isHighPriority) {
            console.log(`[Dashboard] Auto-switching to channel ${channelId} (conditions met)`);
            setSelectedChannel(channelId);

            // Update unread counts - clear unread for this channel since we're switching to it
            setUnreadCounts(prev => {
                const newCounts = new Map(prev);
                newCounts.delete(channelId);
                return newCounts;
            });
        } else {
            console.log(`[Dashboard] Not auto-switching. shouldAutoSwitch=${shouldAutoSwitch}, isHighPriority=${isHighPriority}`);
        }
    }, [selectedChannel, publicKey, localChannels, autoSwitchOnNewMessage]);

    const { connected, channels: natsChannels, messages, subscribeToChannel, publishMessage, setChannelList } = useNatsClient({
        onChannelEvent: handleChannelEvent,
        onNewMessage: handleNewMessage,
        onChannelRefreshNeeded: refreshAllChannelData,
        onChannelShouldSubscribe: (channelId: string) => {
            // Auto-subscribe to new channels when they're added
            subscribeToChannel(channelId).catch(err => {
                console.error(`[Dashboard] Failed to auto-subscribe to channel ${channelId}:`, err);
            });
        }
    });

    // Handle channel reordering
    const handleChannelsReorder = useCallback((newChannels: UserChannel[]) => {
        setUserChannels(newChannels);
    }, []);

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

    // Note: Registration is now handled by RegisterDialog in DashboardLayout
    // No redirect needed here

    // Subscribe to selected channel and mark as read
    useEffect(() => {
        if (selectedChannel && connected) {
            subscribeToChannel(selectedChannel);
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
        }
    }, [selectedChannel, connected, subscribeToChannel]);

    // Additional effect to handle clearing unread counts when already in a channel
    // This handles cases like page refresh when already in a channel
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
    }, [selectedChannel]);

    // Handle page focus/blur to clear unread counts for current channel
    useEffect(() => {
        const handleFocus = () => {
            // When page gains focus, clear unread count for current channel
            if (selectedChannel) {
                setUnreadCounts(prev => {
                    const next = new Map(prev);
                    next.set(selectedChannel, 0);
                    return next;
                });

                // Update last read timestamp to current time
                setLastReadTimestamp(prev => {
                    const next = new Map(prev);
                    next.set(selectedChannel, new Date().toISOString());
                    return next;
                });
            }
        };

        // Add focus event listener
        window.addEventListener('focus', handleFocus);

        // Cleanup
        return () => {
            window.removeEventListener('focus', handleFocus);
        };
    }, [selectedChannel]);

    // Track unread messages for non-selected channels
    // This effect only runs when messages change, not when lastReadTimestamp changes
    useEffect(() => {
        if (!selectedChannel || messages.size === 0) return;

        localChannels.forEach(channel => {
            // Skip selected channel (it's already marked as read)
            if (channel.id === selectedChannel) return;

            const channelMessages = messages.get(channel.id);
            if (!channelMessages || channelMessages.length === 0) return;

            const lastRead = lastReadTimestamp.get(channel.id);
            if (!lastRead) {
                // First time seeing this channel, don't count existing messages as unread
                // They are considered "read" by default when loaded
                setLastReadTimestamp(prev => {
                    const next = new Map(prev);
                    // Set last read to the timestamp of the newest message we know about
                    const newestTimestamp = channelMessages
                        .map(msg => new Date(msg.timestamp))
                        .reduce((newest, current) => current > newest ? current : newest, new Date(0));
                    next.set(channel.id, newestTimestamp.toISOString());
                    return next;
                });
                return;
            }

            // Only count messages that are newer than our last read timestamp
            // and that we haven't already counted
            const unreadCount = unreadCounts.get(channel.id) || 0;
            const lastReadDate = new Date(lastRead);

            // Find new messages since last read
            const newUnreadMessages = channelMessages.filter(msg => {
                return new Date(msg.timestamp) > lastReadDate;
            });

            // Only update if we found genuinely new messages
            if (newUnreadMessages.length > unreadCount) {
                setUnreadCounts(prev => {
                    const next = new Map(prev);
                    next.set(channel.id, newUnreadMessages.length);
                    return next;
                });
            }
        });
    }, [messages, localChannels, selectedChannel, lastReadTimestamp, unreadCounts]);

    // Prefetch user metadata for messages with pubkeys
    useEffect(() => {
        if (!selectedChannel) return;
        const currentMessages = messages.get(selectedChannel);
        if (!currentMessages) return;

        // Extract unique pubkeys from messages
        const pubkeys = Array.from(
            new Set(
                currentMessages
                    .map((msg) => msg.pubkey)
                    .filter((pubkey): pubkey is string => !!pubkey)
            )
        );

        // Prefetch user metadata
        if (pubkeys.length > 0) {
            prefetchUsers(pubkeys);

            // Fetch and cache metadata
            pubkeys.forEach(async (pubkey) => {
                const metadata = await getUserMetadata(pubkey);
                if (metadata) {
                    setUserMetadataMap(prev => new Map(prev).set(pubkey, {
                        is_admin: metadata.is_admin,
                        avatar: metadata.avatar ?? null,
                        id: metadata.id,
                    }));
                } else {
                    // User not found or deleted, provide fallback metadata
                    setUserMetadataMap(prev => new Map(prev).set(pubkey, {
                        is_admin: false,
                        avatar: null,
                        id: '',
                    }));
                }
            });
        }
    }, [messages, selectedChannel, getUserMetadata, prefetchUsers]);

    useEffect(() => {
        if (!publicKey) return;
        setUserMetadataMap(prev => {
            const next = new Map(prev);
            const existing = next.get(publicKey) ?? { is_admin: isAdmin, id: userId || '', avatar: avatar ?? null };
            next.set(publicKey, {
                ...existing,
                is_admin: isAdmin,
                avatar: avatar ?? null,
                ...(userId && { id: userId }),
            });
            return next;
        });
    }, [publicKey, avatar, isAdmin, userId]);

    // Close context menu when clicking outside
    useEffect(() => {
        const handleClick = (e: MouseEvent) => {
            if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
                setContextMenu(null);
            }
            if (messageContextMenuRef.current && !messageContextMenuRef.current.contains(e.target as Node)) {
                setMessageContextMenu(null);
            }
        };
        document.addEventListener("click", handleClick);
        return () => {
            document.removeEventListener("click", handleClick);
        };
    }, []);

    const handleSendMessage = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!messageInput.trim() || !nickname || !selectedChannel) return;

        try {
            if (isAuthenticated) {
                // Sign the message (Authenticated User)
                const signedMsg = await signChatMessage(selectedChannel, nickname, messageInput.trim());

                // Send the signed message via API
                await apiSendMessage(
                    signedMsg.channel,
                    signedMsg.content,
                    signedMsg.message_id,
                    signedMsg.timestamp,
                    signedMsg.message_pubkey,
                    signedMsg.message_signature
                );
            } else {
                // Guest User: Send directly to NATS (unsigned)
                await publishMessage(selectedChannel, nickname, messageInput.trim());
            }

            setMessageInput("");
        } catch (err) {
            console.error("Failed to send message:", err);
            setErrorMessage(err instanceof Error ? err.message : "Failed to send message");
        }
    };

    const handleCreateChannel = async () => {
        console.log("handleCreateChannel", newChannelName, newChannelDescription, persistMessages, maxAge, maxMsgs);

        if (!newChannelName.trim()) {
            setErrorMessage("Channel name is required");
            return;
        }

        setErrorMessage("");
        try {
            const newChannel = await apiCreateChannel(
                newChannelName.trim(),
                newChannelDescription.trim(),
                persistMessages,
                !persistMessages ? maxAge : undefined,
                !persistMessages ? maxMsgs : undefined
            );
            setNewChannelName("");
            setNewChannelDescription("");
            setPersistMessages(true);
            setMaxAge(7);
            setMaxMsgs(1000);
            setChannelDialogOpen(false);

            // Refresh channel list to show the new channel
            await refreshAllChannelData();

            // Automatically select the newly created channel
            if (newChannel && newChannel.id) {
                setSelectedChannel(newChannel.id);
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to create channel";
            setErrorMessage(message);
            console.error("Failed to create channel:", err);
        }
    };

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
            console.error("Failed to fetch bots:", err);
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
            console.error("Failed to create bot:", err);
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
            console.error("Failed to delete bot:", err);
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
            console.error("Failed to toggle bot:", err);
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
            console.error("Failed to regenerate token:", err);
        }
    };

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
    };

    const handleUpdateChannel = async () => {
        if (!editChannelId) return;

        setErrorMessage("");
        try {
            await apiUpdateChannel(editChannelId, {
                description: editChannelDescription.trim(),
                persist_messages: editPersistMessages,
            });
            setEditChannelId(null);
            setEditChannelDescription("");
            setEditPersistMessages(true);
            setEditChannelDialogOpen(false);

            // Refresh channel list to show updated info
            await refreshAllChannelData();
        } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to update channel";
            setErrorMessage(message);
            console.error("Failed to update channel:", err);
        }
    };

    const handleDeleteChannel = async () => {
        if (!channelToDelete || !publicKey) return;

        try {
            // Check if this is a DM channel - use different deletion method
            if (channelToDelete.type === 'dm') {
                // For DM channels, user leaves the channel (removes their membership)
                await leaveChannel(publicKey, channelToDelete.id);
                console.log(`[Dashboard] User left DM channel: ${channelToDelete.name}`);
            } else {
                // For other channels, use admin delete (if user has permission)
                await apiDeleteChannel(channelToDelete.id);
                console.log(`[Dashboard] Admin deleted channel: ${channelToDelete.name}`);
            }

            // If the deleted channel was selected, clear selection
            if (selectedChannel === channelToDelete.id) {
                setSelectedChannel(null);
            }

            setDeleteChannelDialogOpen(false);
            setChannelToDelete(null);

            // Refresh channel list to remove deleted channel
            await refreshAllChannelData();
        } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to delete channel";
            setErrorMessage(message);
            console.error("Failed to delete channel:", err);
            setDeleteChannelDialogOpen(false);
            setChannelToDelete(null);
        }
    };

    const openDeleteDialog = (channel: Channel) => {
        setContextMenu(null);
        setChannelToDelete(channel);
        setDeleteChannelDialogOpen(true);
    };

    const openEditDialog = (channel: Channel) => {
        setContextMenu(null);
        setEditChannelId(channel.id);
        setEditChannelDescription(channel.description);
        setEditPersistMessages(channel.persist_messages);
        setEditChannelDialogOpen(true);
    };


    const handleContextMenu = (e: React.MouseEvent, channel: Channel) => {
        e.preventDefault();
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            channel
        });
    };


    const currentMessages = selectedChannel ? messages.get(selectedChannel) || [] : [];
    const totalMessages = Array.from(messages.values()).reduce((sum, msgs) => sum + msgs.length, 0);

    // Get unique users from all messages
    const activeUsers = new Set(
        Array.from(messages.values()).flat().map(msg => msg.nickname)
    ).size;

    const selectedChannelInfo = selectedChannel ? localChannels.find(c => c.id === selectedChannel) : null;

    // Saved Messages detection by channel type
    const isSavedMessages = selectedChannelInfo?.type === 'owner';

    const headerTitle = selectedChannelInfo?.name || selectedChannel || "Select a channel";
    const headerDescription = selectedChannelInfo?.description || (!selectedChannel ? "Choose a channel from the left sidebar" : "");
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
        refreshAuth,
        logout,
        getPrivateKey,
        handleCopyPrivateKey,
        handleDownloadPrivateKey,
        navItems,
        updateAvatar,
        autoSwitchOnNewMessage,
        toggleAutoSwitch
    };

    // File upload handlers (only for authenticated users)
    const handleDragEnter = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;
        if (!selectedChannel || !canUpload) return;
        setIsDragging(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
    };

    const handleDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);

        const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;
        if (!selectedChannel || !canUpload) return;

        const files = Array.from(e.dataTransfer.files);
        await uploadFiles(files);
    };

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;
        if (!e.target.files || !selectedChannel || !canUpload) return;
        const files = Array.from(e.target.files);
        await uploadFiles(files);
        e.target.value = ""; // Reset input
    };

    const uploadFiles = async (files: File[]) => {
        const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;
        if (!selectedChannel || !nickname || !canUpload) return;

        for (const file of files) {
            const fileName = file.name;
            setUploadingFiles(prev => [...prev, fileName]);

            try {
                // Upload file with channel context
                const uploadResult = await apiUploadFile(file, selectedChannel);

                const fileType = file.type.startsWith("image/") ? "Image" : "File";
                const fileSizeLabel = (file.size / 1024).toFixed(2);

                const attachmentMeta: AttachmentMeta = {
                    id: uploadResult.id,
                    filename: uploadResult.filename ?? uploadResult.file ?? file.name,
                    originalName: uploadResult.original_filename ?? file.name,
                    mimeType: uploadResult.mime_type ?? file.type,
                    size: uploadResult.size ?? file.size,
                    url: uploadResult.url,
                };

                const messagePayload: AttachmentPayload = {
                    type: "attachment",
                    text: `[${fileType}] ${fileName} (${fileSizeLabel} KB)`,
                    attachment: attachmentMeta,
                };

                await publishMessage(selectedChannel, nickname, JSON.stringify(messagePayload));
            } catch (err) {
                console.error("Error uploading file:", err);
                alert(`Failed to upload ${fileName}: ${err instanceof Error ? err.message : 'Unknown error'}`);
            } finally {
                setUploadingFiles(prev => prev.filter(f => f !== fileName));
            }
        }
    };

    // Message editing handlers
    const handleMessageContextMenu = (e: React.MouseEvent, message: Message) => {
        e.preventDefault();

        // Only show context menu for persistent channels
        const channel = localChannels.find(c => c.id === selectedChannel);
        if (!channel?.persist_messages) return;

        setMessageContextMenu({
            x: e.clientX,
            y: e.clientY,
            message
        });
    };

    const openEditMessageDialog = () => {
        if (!messageContextMenu) return;

        setEditingMessage(messageContextMenu.message);
        setEditMessageContent(messageContextMenu.message.content);
        setEditMessageDialogOpen(true);
        setMessageContextMenu(null);
    };

    const handleEditMessage = async () => {
        if (!editingMessage || !editMessageContent.trim()) return;

        try {
            await apiEditMessage(editingMessage.id, editMessageContent.trim());

            // Close dialog - message will be updated via NATS update notice
            setEditMessageDialogOpen(false);
            setEditingMessage(null);
            setEditMessageContent("");
        } catch (err) {
            console.error("Error editing message:", err);
            alert(err instanceof Error ? err.message : "Error editing message");
        }
    };

    const handleDeleteMessage = async (message: Message) => {
        try {
            await apiDeleteMessage(message.id);

            // Message will be removed via NATS delete notice
            setMessageContextMenu(null);
        } catch (err) {
            console.error("Error deleting message:", err);
            alert(err instanceof Error ? err.message : "Error deleting message");
        }
    };

    if (isLoading) {
        return <div className="flex items-center justify-center h-full">Loading...</div>;
    }

    return (
        <>
            <div className="flex h-full">
                {/* Mobile Backdrop */}
                {mobileMenuOpen && (
                    <div
                        className="fixed inset-0 bg-black/50 z-40 md:hidden"
                        onClick={() => setMobileMenuOpen(false)}
                    />
                )}

                <ChannelSidebar
                    mobileMenuOpen={mobileMenuOpen}
                    onCloseMobileMenu={() => setMobileMenuOpen(false)}
                    isAdmin={isAdmin}
                    channelDialogOpen={channelDialogOpen}
                    setChannelDialogOpen={setChannelDialogOpen}
                    newChannelName={newChannelName}
                    setNewChannelName={setNewChannelName}
                    newChannelDescription={newChannelDescription}
                    setNewChannelDescription={setNewChannelDescription}
                    persistMessages={persistMessages}
                    setPersistMessages={setPersistMessages}
                    maxAge={maxAge}
                    setMaxAge={setMaxAge}
                    maxMsgs={maxMsgs}
                    setMaxMsgs={setMaxMsgs}
                    errorMessage={errorMessage}
                    setErrorMessage={setErrorMessage}
                    onCreateChannel={handleCreateChannel}
                    deleteChannelDialogOpen={deleteChannelDialogOpen}
                    setDeleteChannelDialogOpen={setDeleteChannelDialogOpen}
                    channelToDelete={channelToDelete}
                    onDeleteChannel={handleDeleteChannel}
                    onCancelDeleteChannel={() => {
                        setDeleteChannelDialogOpen(false);
                        setChannelToDelete(null);
                    }}
                    memberDialogOpen={memberDialogOpen}
                    setMemberDialogOpen={setMemberDialogOpen}
                    manageMemberChannel={manageMemberChannel}
                    botDialogOpen={botDialogOpen}
                    setBotDialogOpen={setBotDialogOpen}
                    botManageChannel={botManageChannel}
                    bots={bots}
                    createBotDialogOpen={createBotDialogOpen}
                    setCreateBotDialogOpen={setCreateBotDialogOpen}
                    newBotName={newBotName}
                    setNewBotName={setNewBotName}
                    newBotDescription={newBotDescription}
                    setNewBotDescription={setNewBotDescription}
                    botError={botError}
                    setBotError={setBotError}
                    onCreateBot={handleCreateBot}
                    onDeleteBot={handleDeleteBot}
                    onToggleBot={handleToggleBot}
                    onRegenerateToken={handleRegenerateToken}
                    copyToClipboard={copyToClipboard}
                    editMessageDialogOpen={editMessageDialogOpen}
                    setEditMessageDialogOpen={setEditMessageDialogOpen}
                    editMessageContent={editMessageContent}
                    setEditMessageContent={setEditMessageContent}
                    onEditMessage={handleEditMessage}
                    editChannelDialogOpen={editChannelDialogOpen}
                    setEditChannelDialogOpen={setEditChannelDialogOpen}
                    editChannelId={editChannelId}
                    editChannelDescription={editChannelDescription}
                    setEditChannelDescription={setEditChannelDescription}
                    editPersistMessages={editPersistMessages}
                    setEditPersistMessages={setEditPersistMessages}
                    onUpdateChannel={handleUpdateChannel}
                    channels={natsChannels}
                    selectedChannel={selectedChannel}
                    onSelectChannel={(channelId) => setSelectedChannel(channelId)}
                    onContextMenu={handleContextMenu}
                    unreadCounts={unreadCounts}
                    isSubscribedTo={isSubscribedTo}
                    sidebarFooterProps={sidebarFooterProps}
                    enableUserSorting={enableUserSorting}
                    userChannels={userChannels}
                    isLoadingUserChannels={isLoadingUserChannels}
                    onChannelsReorder={handleChannelsReorder}
                    isAuthenticated={isAuthenticated}
                    onRefreshChannels={refreshAllChannelData}
                />

                {/* Main Content Area */}
                <div className="flex-1 flex flex-col bg-background min-w-0">
                    <ChannelHeader
                        onMobileMenuClick={() => setMobileMenuOpen(true)}
                        title={headerTitle}
                        description={headerDescription}
                        selectedChannelInfo={selectedChannelInfo as Channel | null}
                        showServerStats={showServerStats}
                        onToggleServerStats={() => setShowServerStats(prev => !prev)}
                    />

                    <div className="flex-1 overflow-hidden">
                        <div className="h-full flex">
                            <ChatArea
                                isDragging={isDragging}
                                selectedChannel={selectedChannel}
                                isAuthenticated={isAuthenticated}
                                selectedChannelInfo={selectedChannelInfo as Channel | null}
                                onDragEnter={handleDragEnter}
                                onDragLeave={handleDragLeave}
                                onDragOver={handleDragOver}
                                onDrop={handleDrop}
                                currentMessages={currentMessages}
                                uploadingFiles={uploadingFiles}
                                userMetadataMap={userMetadataMap}
                                onMessageContextMenu={handleMessageContextMenu}
                                fileInputRef={fileInputRef}
                                onFileSelect={handleFileSelect}
                                onSendMessage={handleSendMessage}
                                messageInput={messageInput}
                                onMessageInputChange={setMessageInput}
                                messagePlaceholder={messagePlaceholder}
                                connected={connected}
                                nickname={nickname}
                            />

                            <StatsSidebar
                                open={showServerStats}
                                onClose={() => setShowServerStats(false)}
                                totalMessages={totalMessages}
                                currentChannelMessages={currentMessages.length}
                                activeUsers={activeUsers}
                                connected={connected}
                            />
                        </div>
                    </div>
                </div>
            </div>

      
            <ChannelContextMenu
                contextMenu={contextMenu}
                contextMenuRef={contextMenuRef as RefObject<HTMLDivElement>}
                isPushSupported={isPushSupported}
                isSubscribedTo={isSubscribedTo}
                subscribePush={subscribePush}
                unsubscribePush={unsubscribePush}
                isPushLoading={isPushLoading}
                isAdmin={isAdmin}
                openEditDialog={openEditDialog}
                openBotDialog={openBotDialog}
                openMemberDialog={openMemberDialog}
                openDeleteDialog={openDeleteDialog}
                onClose={() => setContextMenu(null)}
            />

            <MessageContextMenu
                contextMenu={messageContextMenu}
                contextMenuRef={messageContextMenuRef as RefObject<HTMLDivElement>}
                nickname={nickname}
                openEditMessageDialog={openEditMessageDialog}
                onDeleteMessage={handleDeleteMessage}
            />
        </>
    );
}
