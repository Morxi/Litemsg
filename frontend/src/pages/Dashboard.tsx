import { ChannelMemberDialog } from "@/components/ChannelMemberDialog";
import RegisterDialog from "@/components/RegisterDialog";
import { ThemeCustomizer } from "@/components/theme-customizer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
    Item,
    ItemActions,
    ItemContent,
    ItemDescription,
    ItemGroup,
    ItemHeader,
    ItemMedia,
    ItemTitle,
} from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { UserBadge } from "@/components/UserBadge";
import { useCryptoAuth } from "@/context/CryptoAuthContext";
import { useNatsClient, type Channel } from "@/hooks/useNatsClient";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { useUserMetadata } from "@/hooks/useUserMetadata";
import { createChannel as apiCreateChannel, deleteChannel as apiDeleteChannel, deleteMessage as apiDeleteMessage, editMessage as apiEditMessage, sendMessage as apiSendMessage, updateChannel as apiUpdateChannel, uploadFile as apiUploadFile } from "@/lib/api";
import { getPrivateKey } from "@/lib/crypto";
import { signChatMessage } from "@/lib/message";
import { cn } from "@/lib/utils";
import { Activity, AlertTriangle, Bot, CheckCircle2, Copy, Database, Download, Edit, FileIcon, Hash, Key, LayoutDashboard, LogOut, Menu, MessageSquare, Plus, RefreshCw, Send, Server, Settings, Trash2, Upload, User, Users, Volume2, X, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

interface BotConfig {
    id: string;
    name: string;
    description: string;
    token: string;
    enabled: boolean;
    created: string;
}

interface Message {
    id: string;
    channel: string;
    nickname: string;
    content: string;
    timestamp: string;
}

interface AttachmentMeta {
    id?: string;
    filename?: string;
    originalName?: string;
    mimeType?: string;
    size?: number;
    url?: string;
}

interface AttachmentPayload {
    type?: string;
    text?: string;
    attachment?: AttachmentMeta;
    attachments?: AttachmentMeta[];
}

const parseAttachmentPayload = (content: string): AttachmentPayload | null => {
    try {
        const data = JSON.parse(content);
        if (typeof data === "object" && data !== null) {
            return data as AttachmentPayload;
        }
    } catch {
        // Ignore parsing errors for non-JSON messages
    }
    return null;
};

const collectAttachments = (payload: AttachmentPayload | null): AttachmentMeta[] => {
    if (!payload) return [];
    const list: AttachmentMeta[] = [];
    if (payload.attachment) {
        list.push(payload.attachment);
    }
    if (Array.isArray(payload.attachments)) {
        payload.attachments.forEach((attachment) => {
            if (attachment) {
                list.push(attachment);
            }
        });
    }
    return list.filter((attachment) => attachment.url);
};

const formatFileSize = (size?: number) => {
    if (size === undefined || size === null) return "";
    if (size >= 1024 * 1024) {
        return `${(size / (1024 * 1024)).toFixed(2)} MB`;
    }
    if (size >= 1024) {
        return `${(size / 1024).toFixed(1)} KB`;
    }
    return `${size} B`;
};

const isImageAttachment = (attachment: AttachmentMeta) => {
    const mime = attachment.mimeType?.toLowerCase() ?? "";
    if (mime.startsWith("image/")) return true;
    const name = attachment.originalName ?? attachment.filename ?? "";
    return /\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(name);
};

const getFileExtension = (name?: string) => {
    if (!name) return "";
    const parts = name.split(".");
    return parts.length > 1 ? parts.pop()?.toUpperCase() ?? "" : "";
};

const getAttachmentName = (attachment: AttachmentMeta) => {
    return attachment.originalName ?? attachment.filename ?? "Attachment";
};

const AttachmentItem = ({ attachment }: { attachment: AttachmentMeta }) => {
    const name = getAttachmentName(attachment);
    const sizeLabel = formatFileSize(attachment.size);
    const isImage = isImageAttachment(attachment);
    const downloadUrl = attachment.url ?? "#";
    const extension = getFileExtension(name);

    return (
        <Item variant="outline" className="flex w-full flex-col gap-3 border-border bg-background/70 p-4">
            {isImage ? (
                <div className="w-full overflow-hidden rounded-md border border-border bg-muted">
                    <img
                        src={downloadUrl}
                        alt={name}
                        className="h-48 w-full object-cover"
                        loading="lazy"
                    />
                </div>
            ) : (
                <ItemMedia
                    variant="icon"
                    className="size-12 rounded-md border border-dashed border-border bg-muted text-xs font-semibold uppercase"
                >
                    {extension || "FILE"}
                </ItemMedia>
            )}
            <ItemContent className="w-full">
                <ItemHeader>
                    <ItemTitle className="flex-1 truncate">{name}</ItemTitle>
                    {sizeLabel && <span className="text-xs text-muted-foreground">{sizeLabel}</span>}
                </ItemHeader>
                {attachment.mimeType && (
                    <ItemDescription>{attachment.mimeType}</ItemDescription>
                )}
            </ItemContent>
            <ItemActions className="w-full justify-end gap-2">
                <Button
                    size="sm"
                    variant="secondary"
                    asChild
                >
                    <a href={downloadUrl} target="_blank" rel="noopener noreferrer" download={name}>
                        下载
                    </a>
                </Button>
                {isImage && (
                    <Button
                        size="sm"
                        variant="outline"
                        asChild
                    >
                        <a href={downloadUrl} target="_blank" rel="noopener noreferrer">
                            预览
                        </a>
                    </Button>
                )}
            </ItemActions>
        </Item>
    );
};

// Helper function to render message content with clickable links
const renderMessageContent = (content: string) => {
    // URL regex pattern
    const urlPattern = /(https?:\/\/[^\s]+|\/api\/files\/[^\s]+)/g;
    const parts = content.split(urlPattern);

    return parts.map((part, index) => {
        // Check if this part is a URL
        if (part.match(urlPattern)) {
            return (
                <a
                    key={index}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-500 hover:text-blue-600 underline break-all"
                    onClick={(e) => e.stopPropagation()} // Prevent triggering parent click events
                >
                    {part}
                </a>
            );
        }
        // Regular text - preserve line breaks
        return part.split('\n').map((line, lineIndex, array) => (
            <span key={`${index}-${lineIndex}`}>
                {line}
                {lineIndex < array.length - 1 && <br />}
            </span>
        ));
    });
};

export default function Dashboard() {
    const { isAuthenticated, isGuest, isAdmin, nickname, userId, isLoading, logout, hasLocalKeys, refreshAuth } = useCryptoAuth();
    const { connected, channels, messages, subscribeToChannel, publishMessage, refreshChannels } = useNatsClient();
    const { getUserMetadata, prefetchUsers } = useUserMetadata();
    const location = useLocation();

    // Settings & User Info State
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isExportKeyOpen, setIsExportKeyOpen] = useState(false);
    const [showPrivateKey, setShowPrivateKey] = useState(false);
    const [copySuccess, setCopySuccess] = useState(false);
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
    const [userMetadataMap, setUserMetadataMap] = useState<Map<string, { is_admin: boolean; avatar?: string; id?: string }>>(new Map());
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const contextMenuRef = useRef<HTMLDivElement>(null);
    const messageContextMenuRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Member Management State
    const [memberDialogOpen, setMemberDialogOpen] = useState(false);
    const [manageMemberChannel, setManageMemberChannel] = useState<Channel | null>(null);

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

    // Track unread messages for non-selected channels
    useEffect(() => {
        channels.forEach(channel => {
            const channelMessages = messages.get(channel.id);
            if (!channelMessages || channel.id === selectedChannel) return;

            const lastRead = lastReadTimestamp.get(channel.id);
            if (!lastRead) {
                // First time seeing this channel, set unread to 0
                setUnreadCounts(prev => {
                    const next = new Map(prev);
                    if (!prev.has(channel.id)) {
                        next.set(channel.id, 0);
                    }
                    return next;
                });
                return;
            }

            // Count messages newer than last read timestamp
            const unread = channelMessages.filter(msg =>
                new Date(msg.timestamp) > new Date(lastRead)
            ).length;

            setUnreadCounts(prev => {
                const next = new Map(prev);
                if (prev.get(channel.id) !== unread) {
                    next.set(channel.id, unread);
                }
                return next;
            });
        });
    }, [messages, channels, selectedChannel, lastReadTimestamp]);

    // Auto-scroll to bottom when new messages arrive
    useEffect(() => {
        if (!selectedChannel) return;
        const currentMessages = messages.get(selectedChannel);
        if (currentMessages && currentMessages.length > 0) {
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages, selectedChannel]);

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
                        avatar: metadata.avatar,
                        id: metadata.id,
                    }));
                }
            });
        }
    }, [messages, selectedChannel, getUserMetadata, prefetchUsers]);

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
                const signedMsg = await signChatMessage(
                    selectedChannel,
                    nickname,
                    messageInput.trim()
                );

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
            await refreshChannels();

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
            await refreshChannels();
        } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to update channel";
            setErrorMessage(message);
            console.error("Failed to update channel:", err);
        }
    };

    const handleDeleteChannel = async () => {
        if (!channelToDelete) return;

        try {
            await apiDeleteChannel(channelToDelete.id);

            // If the deleted channel was selected, clear selection
            if (selectedChannel === channelToDelete.id) {
                setSelectedChannel(null);
            }

            setDeleteChannelDialogOpen(false);
            setChannelToDelete(null);

            // Refresh channel list to remove deleted channel
            await refreshChannels();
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

    const selectedChannelInfo = selectedChannel ? channels.find(c => c.id === selectedChannel) : undefined;
    const headerTitle = selectedChannelInfo?.name || selectedChannel || "Select a channel";
    const headerDescription = selectedChannelInfo?.description || (!selectedChannel ? "Choose a channel from the left sidebar" : "");
    const messagePlaceholder = selectedChannelInfo
        ? `Message #${selectedChannelInfo.name}`
        : selectedChannel
            ? `Message #${selectedChannel}`
            : "Select a channel to start chatting";

    const getAvatarColor = (name: string) => {
        const colors = [
            "bg-blue-500",
            "bg-green-500",
            "bg-purple-500",
            "bg-orange-500",
            "bg-pink-500",
            "bg-indigo-500",
            "bg-yellow-500",
            "bg-red-500",
        ];
        const index = name.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) % colors.length;
        return colors[index];
    };

    const formatTime = (timestamp: string) => {
        const date = new Date(timestamp);
        return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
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
        const channel = channels.find(c => c.id === selectedChannel);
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

                {/* Channel List Sidebar */}
                <div className={`
                    fixed inset-y-0 left-0 z-50 w-72 bg-sidebar border-r border-sidebar-border flex flex-col transition-transform duration-200 ease-in-out 
                    md:translate-x-0 md:relative md:w-60 md:flex
                    ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
                `}>
                    {/* Channel Categories */}
                    <div className="h-12 border-b border-sidebar-border flex items-center justify-between px-4">
                        <h3 className="text-sidebar-foreground font-semibold text-sm uppercase tracking-wide">Channels</h3>
                        <div className="flex items-center gap-1">
                            {isAdmin && (
                                <Dialog open={channelDialogOpen} onOpenChange={setChannelDialogOpen}>
                                    <DialogTrigger asChild>
                                        <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-muted-foreground hover:text-sidebar-foreground">
                                            <Plus className="h-4 w-4" />
                                        </Button>
                                    </DialogTrigger>
                                    <DialogContent className="bg-card text-card-foreground border-border sm:max-w-[425px]">
                                        <form
                                            onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
                                                e.preventDefault();
                                                handleCreateChannel();
                                            }}
                                        >
                                            <DialogHeader>
                                                <DialogTitle>Create New Channel</DialogTitle>
                                                <DialogDescription>
                                                    Make changes to your channel here. Click create when you&apos;re done.
                                                </DialogDescription>
                                            </DialogHeader>


                                            <div className="grid gap-4">
                                                {errorMessage && (
                                                    <div className="bg-destructive/10 border border-destructive/50 text-destructive px-4 py-3 rounded">
                                                        {errorMessage}
                                                    </div>
                                                )}
                                                <div className="grid gap-3">
                                                    <Label htmlFor="channelName">Channel Name</Label>
                                                <Input
                                                    id="channelName"
                                                    name="channelName"
                                                    value={newChannelName}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                                        setNewChannelName(e.target.value);
                                                        setErrorMessage("");
                                                    }}
                                                    placeholder="e.g., dev-team"
                                                    className="bg-background border-input text-foreground"
                                                />
                                            </div>
                                            <div className="grid gap-3">
                                                <Label htmlFor="channelDescription">Description (optional)</Label>
                                                <Input
                                                    id="channelDescription"
                                                    name="channelDescription"
                                                    value={newChannelDescription}
                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                                        setNewChannelDescription(e.target.value)
                                                    }
                                                    placeholder="What's this channel about?"
                                                    className="bg-background border-input text-foreground"
                                                />
                                            </div>
                                            <div className="flex items-center justify-between space-x-2">
                                                <div className="flex-1">
                                                    <Label htmlFor="persistMessages" className="text-sm font-medium">
                                                        Persist Messages to Database
                                                    </Label>
                                                    <p className="text-xs text-muted-foreground mt-1">
                                                        {persistMessages
                                                            ? "Messages will be saved permanently"
                                                            : "Messages only in JetStream (temporary)"}
                                                    </p>
                                                </div>
                                                <Switch
                                                    id="persistMessages"
                                                    checked={persistMessages}
                                                    onCheckedChange={setPersistMessages}
                                                />
                                            </div>

                                            {/* Retention Settings for Non-Persistent Channels */}
                                            {!persistMessages && (
                                                <>
                                                    <div className="grid gap-3 pt-2 border-t border-border">
                                                        <Label htmlFor="maxAge" className="text-sm font-medium">
                                                            Message Retention Time (days)
                                                        </Label>
                                                        <Input
                                                            id="maxAge"
                                                            name="maxAge"
                                                            type="number"
                                                            min="1"
                                                            max="365"
                                                            value={maxAge}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                                                setMaxAge(parseInt(e.target.value) || 7)
                                                            }
                                                            placeholder="7"
                                                            className="bg-background border-input text-foreground"
                                                        />
                                                        <p className="text-xs text-muted-foreground -mt-2">
                                                            Messages older than this will be automatically deleted
                                                        </p>
                                                    </div>
                                                    <div className="grid gap-3">
                                                        <Label htmlFor="maxMsgs" className="text-sm font-medium">
                                                            Maximum Messages
                                                        </Label>
                                                        <Input
                                                            id="maxMsgs"
                                                            name="maxMsgs"
                                                            type="number"
                                                            min="10"
                                                            max="1000000"
                                                            value={maxMsgs}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                                                setMaxMsgs(parseInt(e.target.value) || 1000)
                                                            }
                                                            placeholder="1000"
                                                            className="bg-background border-input text-foreground"
                                                        />
                                                        <p className="text-xs text-muted-foreground -mt-2">
                                                            Maximum number of messages to retain in the stream
                                                        </p>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                            <DialogFooter className="mt-4">
                                        <DialogClose asChild>
                                            <Button type="button" variant="outline">
                                                Cancel
                                            </Button>
                                        </DialogClose>
                                        <Button type="submit">Create Channel</Button>
                                    </DialogFooter>
                                        </form>
                                </DialogContent>
                            </Dialog>
                            )}

                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 w-6 p-0 md:hidden text-muted-foreground hover:text-sidebar-foreground"
                                onClick={() => setMobileMenuOpen(false)}
                            >
                                <X className="h-4 w-4" />
                            </Button>
                        </div>

                        {/* Delete Channel Confirmation Dialog */}
                        <Dialog open={deleteChannelDialogOpen} onOpenChange={setDeleteChannelDialogOpen}>
                            <DialogContent className="bg-card text-card-foreground border-border">
                                <DialogHeader>
                                    <DialogTitle>Delete Channel</DialogTitle>
                                </DialogHeader>
                                <div className="space-y-4">
                                    <p className="text-muted-foreground">
                                        Are you sure you want to delete the channel <span className="font-semibold text-foreground">#{channelToDelete?.name}</span>?
                                    </p>
                                    <p className="text-sm text-muted-foreground">
                                        This will deactivate the channel. All existing messages will be preserved, but users won't be able to access this channel anymore.
                                    </p>
                                    <div className="flex gap-2 justify-end">
                                        <Button
                                            variant="outline"
                                            onClick={() => {
                                                setDeleteChannelDialogOpen(false);
                                                setChannelToDelete(null);
                                            }}
                                            className="border-border text-muted-foreground hover:bg-accent"
                                        >
                                            Cancel
                                        </Button>
                                        <Button
                                            onClick={handleDeleteChannel}
                                            variant="destructive"
                                        >
                                            Delete Channel
                                        </Button>
                                    </div>
                                </div>
                            </DialogContent>
                        </Dialog>

                        {/* Channel Member Dialog */}
                        <ChannelMemberDialog
                            open={memberDialogOpen}
                            onOpenChange={setMemberDialogOpen}
                            channel={manageMemberChannel}
                        />

                        {/* Bot Management Dialog */}
                        <Dialog open={botDialogOpen} onOpenChange={setBotDialogOpen}>
                            <DialogContent className="bg-card text-card-foreground border-border max-w-3xl">
                                <DialogHeader>
                                    <DialogTitle>Bot Management - #{botManageChannel?.name}</DialogTitle>
                                    <DialogDescription>
                                        Create and manage bots for this channel. Bots can send messages via API using their authentication token.
                                    </DialogDescription>
                                </DialogHeader>
                                {/*
                                   "Create New Bot" now opens a dialog popup for input.
                                   We define newCreateBotDialogOpen state variable below.
                                */}
                                <div className="space-y-4">
                                    {/* Create New Bot Button */}
                                    <Button
                                        onClick={() => {
                                            setCreateBotDialogOpen(true);
                                            setNewBotName("");
                                            setNewBotDescription("");
                                            setBotError("");
                                        }}
                                        className="mb-2"
                                    >
                                        <Plus className="mr-2 h-4 w-4" />
                                        Create New Bot
                                    </Button>

                                    {/* Create New Bot Dialog */}
                                    <Dialog open={createBotDialogOpen} onOpenChange={setCreateBotDialogOpen}>
                                        <DialogContent className="bg-card text-card-foreground border-border">
                                            <DialogHeader>
                                                <DialogTitle>Create New Bot</DialogTitle>
                                                <DialogDescription>
                                                    Enter bot details to create a new bot for this channel.
                                                </DialogDescription>
                                            </DialogHeader>
                                            <form
                                                onSubmit={e => {
                                                    e.preventDefault();
                                                    handleCreateBot();
                                                }}
                                            >
                                                {botError && (
                                                    <div className="bg-destructive/10 border border-destructive/50 text-destructive px-4 py-2 rounded text-sm mb-4">
                                                        {botError}
                                                    </div>
                                                )}
                                                <div className="grid gap-4">
                                                    <div className="grid gap-3">
                                                        <Label htmlFor="botName">Bot Name</Label>
                                                        <Input
                                                            id="botName"
                                                            name="botName"
                                                            value={newBotName}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                                                setNewBotName(e.target.value);
                                                                setBotError("");
                                                            }}
                                                            placeholder="e.g., GitHub Notifier"
                                                            className="bg-background border-input text-foreground"
                                                        />
                                                    </div>
                                                    <div className="grid gap-3">
                                                        <Label htmlFor="botDescription">Description (optional)</Label>
                                                        <Input
                                                            id="botDescription"
                                                            name="botDescription"
                                                            value={newBotDescription}
                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewBotDescription(e.target.value)}
                                                            placeholder="What does this bot do?"
                                                            className="bg-background border-input text-foreground"
                                                        />
                                                    </div>
                                                </div>
                                                <DialogFooter className="mt-6">
                                                    <DialogClose asChild>
                                                        <Button type="button" variant="outline">
                                                            Cancel
                                                        </Button>
                                                    </DialogClose>
                                                    <Button type="submit">
                                                        <Plus className="mr-2 h-4 w-4" />
                                                        Create Bot
                                                    </Button>
                                                </DialogFooter>
                                            </form>
                                        </DialogContent>
                                    </Dialog>

                                    {/* Bot List */}
                                    <div className="space-y-2">
                                        <h3 className="font-semibold text-sm">Existing Bots</h3>
                                        {bots.length === 0 ? (
                                            <p className="text-sm text-muted-foreground py-4 text-center">No bots created yet</p>
                                        ) : (
                                            <div className="space-y-2 max-h-96 overflow-y-auto">
                                                {bots.map((bot) => (
                                                    <div key={bot.id} className="border border-border rounded-lg p-4 space-y-3">
                                                        <div className="flex items-start justify-between">
                                                            <div className="flex-1">
                                                                <div className="flex items-center gap-2">
                                                                    <Bot className="h-4 w-4 text-muted-foreground" />
                                                                    <h4 className="font-semibold">{bot.name}</h4>
                                                                    <Switch
                                                                        checked={bot.enabled}
                                                                        onCheckedChange={(checked) => handleToggleBot(bot.id, checked)}
                                                                    />
                                                                </div>
                                                                {bot.description && (
                                                                    <p className="text-sm text-muted-foreground mt-1">{bot.description}</p>
                                                                )}
                                                            </div>
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                onClick={() => handleDeleteBot(bot.id)}
                                                                className="text-destructive hover:text-destructive"
                                                            >
                                                                <Trash2 className="h-4 w-4" />
                                                            </Button>
                                                        </div>

                                                        <div className="space-y-2">
                                                            <Label className="text-xs text-muted-foreground">Authentication Token</Label>
                                                            <div className="flex gap-2">
                                                                <Input
                                                                    value={bot.token}
                                                                    readOnly
                                                                    className="bg-background border-input text-foreground font-mono text-xs"
                                                                />
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    onClick={() => copyToClipboard(bot.token)}
                                                                    title="Copy token"
                                                                >
                                                                    <Copy className="h-4 w-4" />
                                                                </Button>
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    onClick={() => handleRegenerateToken(bot.id)}
                                                                    title="Regenerate token"
                                                                >
                                                                    <RefreshCw className="h-4 w-4" />
                                                                </Button>
                                                            </div>
                                                            <div className="bg-muted/50 rounded p-3 text-xs font-mono space-y-2">
                                                                <p className="text-muted-foreground">Example API Request:</p>
                                                                <code className="block text-foreground">
                                                                    curl -X POST http://localhost:8090/api/bot/message \<br />
                                                                    &nbsp;&nbsp;-H "Authorization: Bearer {bot.token}" \<br />
                                                                    &nbsp;&nbsp;-H "Content-Type: application/json" \<br />
                                                                    &nbsp;&nbsp;-d '{"{"}"content": "Hello from bot!"{"}"}'
                                                                </code>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </DialogContent>
                        </Dialog>

                        {/* Edit Message Dialog */}
                        <Dialog open={editMessageDialogOpen} onOpenChange={setEditMessageDialogOpen}>
                            <DialogContent className="bg-card text-card-foreground border-border">
                                <DialogHeader>
                                    <DialogTitle>Edit Message</DialogTitle>
                                    <DialogDescription>
                                        Edit your message content. Click save when you&apos;re done.
                                    </DialogDescription>
                                </DialogHeader>
                                <form
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        handleEditMessage();
                                    }}
                                >
                                    <div className="grid gap-4">
                                        <div className="grid gap-3">
                                            <Label htmlFor="editMessageContent">Message Content</Label>
                                            <Input
                                                id="editMessageContent"
                                                name="editMessageContent"
                                                value={editMessageContent}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditMessageContent(e.target.value)}
                                                placeholder="Enter message content"
                                                className="bg-background border-input text-foreground"
                                            />
                                        </div>
                                    </div>
                                    <DialogFooter className="mt-6">
                                        <DialogClose asChild>
                                            <Button type="button" variant="outline">
                                                Cancel
                                            </Button>
                                        </DialogClose>
                                        <Button type="submit" disabled={!editMessageContent.trim()}>
                                            Save Changes
                                        </Button>
                                    </DialogFooter>
                                </form>
                            </DialogContent>
                        </Dialog>

                        {/* Edit Channel Dialog */}
                        <Dialog open={editChannelDialogOpen} onOpenChange={setEditChannelDialogOpen}>
                            <DialogContent className="bg-card text-card-foreground border-border">
                                <DialogHeader>
                                    <DialogTitle>Edit Channel Settings</DialogTitle>
                                    <DialogDescription>
                                        Make changes to your channel here. Click save when you&apos;re done.
                                    </DialogDescription>
                                </DialogHeader>
                                <form
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        handleUpdateChannel();
                                    }}
                                >
                                    {errorMessage && (
                                        <div className="bg-destructive/10 border border-destructive/50 text-destructive px-4 py-3 rounded mb-4">
                                            {errorMessage}
                                        </div>
                                    )}
                                    <div className="grid gap-4">
                                        <div className="grid gap-3">
                                            <Label htmlFor="editChannelName">Channel Name</Label>
                                            <div id="editChannelName" className="text-sm text-muted-foreground">
                                                #{channels.find(c => c.id === editChannelId)?.name}
                                            </div>
                                        </div>
                                        <div className="grid gap-3">
                                            <Label htmlFor="editChannelDescription">Description</Label>
                                            <Input
                                                id="editChannelDescription"
                                                name="editChannelDescription"
                                                value={editChannelDescription}
                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditChannelDescription(e.target.value)}
                                                placeholder="What's this channel about?"
                                                className="bg-background border-input text-foreground"
                                            />
                                        </div>
                                        <div className="flex items-center justify-between space-x-2">
                                            <div className="flex-1">
                                                <Label htmlFor="editPersistMessages" className="text-sm font-medium">
                                                    Persist Messages to Database
                                                </Label>
                                                <p className="text-xs text-muted-foreground mt-1">
                                                    {editPersistMessages
                                                        ? "Messages will be saved permanently"
                                                        : "Messages only in JetStream (temporary)"}
                                                </p>
                                            </div>
                                            <Switch
                                                id="editPersistMessages"
                                                checked={editPersistMessages}
                                                onCheckedChange={setEditPersistMessages}
                                            />
                                        </div>
                                    </div>
                                    <DialogFooter className="mt-6">
                                        <DialogClose asChild>
                                            <Button variant="outline" type="button">Cancel</Button>
                                        </DialogClose>
                                        <Button type="submit">Save changes</Button>
                                    </DialogFooter>
                                </form>
                            </DialogContent>
                        </Dialog>
                    </div>

                    <div className="flex-1 overflow-y-auto">
                        {channels.map((channel) => {
                            const isSelected = selectedChannel === channel.id;
                            const unreadCount = unreadCounts.get(channel.id) || 0;
                            return (
                                <button
                                    key={channel.id}
                                    onClick={() => {
                                        setSelectedChannel(channel.id);
                                        setMobileMenuOpen(false);
                                    }}
                                    onContextMenu={(e) => handleContextMenu(e, channel)}
                                    className={`w-full flex items-center gap-2 px-4 py-2 text-left transition-colors ${isSelected ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/50 hover:text-accent-foreground'
                                        }`}
                                    title={channel.persist_messages ? "Messages persisted to DB" : "Temporary messages only"}
                                >
                                    <Hash className="h-4 w-4" />
                                    <div className="flex-1 flex items-center justify-between gap-2">
                                        <span className="text-sm truncate flex-1">{channel.name}</span>
                                        <div className="flex items-center gap-1">
                                            {isSubscribedTo(channel.id) && (
                                                <Volume2 className="h-3 w-3 text-green-500" />
                                            )}
                                            {unreadCount > 0 && (
                                                <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
                                                    {unreadCount > 99 ? '99+' : unreadCount}
                                                </span>
                                            )}
                                            {channel.persist_messages ? (
                                                <Database className="h-3 w-3 text-blue-400" />
                                            ) : (
                                                <Zap className="h-3 w-3 text-yellow-400" />
                                            )}
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>

                    {/* User Info - Merged from DashboardLayout */}
                    <div className="px-2 py-2.5 border-t border-sidebar-border bg-sidebar">
                        <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
                            <DialogTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground gap-2 w-full justify-start h-auto py-2 px-2"
                                >
                                    {nickname ? (
                                        <div className="relative flex-shrink-0">
                                            <div className={`w-8 h-8 rounded-full ${getAvatarColor(nickname)} flex items-center justify-center text-white font-semibold text-xs`}>
                                                {nickname.charAt(0).toUpperCase()}
                                            </div>
                                            <div className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-sidebar ${connected ? 'bg-green-500' : 'bg-gray-400'}`}
                                                title={connected ? 'Online' : 'Offline'} />
                                        </div>
                                    ) : (
                                        <User className="h-8 w-8 p-1 bg-muted rounded-full" />
                                    )}

                                    <div className="flex flex-col items-start overflow-hidden flex-1 min-w-0">
                                        <div className="flex items-center gap-1 w-full">
                                            <span className="text-sm font-medium leading-none truncate">{nickname || "Guest"}</span>
                                            {isAuthenticated && (
                                                <UserBadge
                                                    isAdmin={isAdmin} 
                                                    isVerified={true}
                                                    verifiedVariant="check" 
                                                    size="sm"
                                                />
                                            )}
                                        </div>
                                        <span className="text-xs text-muted-foreground truncate w-full text-left">
                                            {isAuthenticated ? "Secure Account" : "Guest User"}
                                        </span>
                                    </div>
                                    <Settings className="h-4 w-4 text-muted-foreground flex-shrink-0 ml-1" />
                                </Button>
                            </DialogTrigger>
                            <DialogContent className="max-w-md bg-card text-card-foreground border-border">
                                <DialogHeader>
                                    <DialogTitle>Settings</DialogTitle>
                                    <DialogDescription>Manage your account and preferences</DialogDescription>
                                </DialogHeader>
                                <div className="space-y-4">
                                    <div className="space-y-2">
                                        <div className="flex items-center gap-2">
                                            <User className="h-4 w-4 text-muted-foreground" />
                                            <div>
                                                <p className="text-sm font-medium">{nickname}</p>
                                                {isAuthenticated && (
                                                    <p className="text-xs text-muted-foreground font-mono mt-0.5">
                                                        UID: {userId}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                        <p className="text-xs text-muted-foreground">
                                            {isAuthenticated
                                                ? "🔐 Anonymous account secured by Ed25519 keys"
                                                : "👤 Guest account (temporary session)"}
                                        </p>
                                    </div>

                                    <nav className="space-y-2">
                                        <h4 className="text-sm font-semibold text-foreground">Navigation</h4>
                                        {navItems.map((item) => {
                                            const Icon = item.icon;
                                            const isActive = location.pathname === item.href;

                                            return (
                                                <Link
                                                    key={item.href}
                                                    to={item.href}
                                                    onClick={() => setIsSettingsOpen(false)}
                                                    className={cn(
                                                        "flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-sm",
                                                        isActive
                                                            ? "bg-accent text-accent-foreground font-medium"
                                                            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                                                    )}
                                                >
                                                    <Icon className="h-4 w-4" />
                                                    {item.label}
                                                </Link>
                                            );
                                        })}
                                    </nav>

                                    <div className="pt-4 border-t border-border space-y-2">
                                        {/* Push Notification Toggle */}
                                        {isPushSupported && selectedChannel && (
                                            <div className="flex items-center justify-between px-3 py-2 rounded-md border border-border bg-muted/30">
                                                <div className="flex items-center gap-2">
                                                    <div className="bg-blue-500/10 p-1.5 rounded-md">
                                                        <MessageSquare className="h-4 w-4 text-blue-500" />
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="text-sm font-medium">Notifications</span>
                                                        <span className="text-xs text-muted-foreground">
                                                            Push for #{selectedChannelInfo?.name || "channel"}
                                                        </span>
                                                    </div>
                                                </div>
                                                <Switch
                                                    checked={selectedChannelInfo ? isSubscribedTo(selectedChannelInfo.id) : false}
                                                    onCheckedChange={(checked) => {
                                                        if (selectedChannelInfo) {
                                                            if (checked) {
                                                                subscribePush(selectedChannelInfo.id);
                                                            } else {
                                                                unsubscribePush(selectedChannelInfo.id);
                                                            }
                                                        }
                                                    }}
                                                    disabled={isPushLoading || !selectedChannelInfo}
                                                />
                                            </div>
                                        )}

                                        <ThemeCustomizer>
                                            <Button
                                                variant="outline"
                                                className="w-full justify-start gap-2"
                                                onClick={() => {
                                                    setIsSettingsOpen(false);
                                                }}
                                            >
                                                <Settings className="h-4 w-4" />
                                                Theme Settings
                                            </Button>
                                        </ThemeCustomizer>

                                        {(isAuthenticated || hasLocalKeys) && (
                                            <Button
                                                variant="outline"
                                                className="w-full justify-start gap-2 text-orange-600 hover:text-orange-700 hover:bg-orange-50 dark:hover:bg-orange-950"
                                                onClick={() => {
                                                    setIsExportKeyOpen(true);
                                                    setIsSettingsOpen(false);
                                                }}
                                            >
                                                <Key className="h-4 w-4" />
                                                Export Private Key
                                            </Button>
                                        )}

                                        <Button
                                            variant="outline"
                                            className="w-full justify-start gap-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                                            onClick={() => {
                                                logout();
                                                setIsSettingsOpen(false);
                                            }}
                                        >
                                            <LogOut className="h-4 w-4" />
                                            Logout
                                        </Button>
                                    </div>
                                </div>
                            </DialogContent>
                        </Dialog>

                        {/* Export Private Key Dialog */}
                        <Dialog open={isExportKeyOpen} onOpenChange={(open) => {
                            setIsExportKeyOpen(open);
                            if (!open) setShowPrivateKey(false);
                        }}>
                            <DialogContent className="max-w-md bg-card text-card-foreground border-border">
                                <DialogHeader>
                                    <DialogTitle className="flex items-center gap-2 text-orange-600 dark:text-orange-400">
                                        <AlertTriangle className="h-5 w-5" />
                                        Export Private Key
                                    </DialogTitle>
                                    <DialogDescription>
                                        Your private key is the only way to access your account. Keep it safe.
                                    </DialogDescription>
                                </DialogHeader>

                                <div className="space-y-4">
                                    <div className="bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-lg p-4 space-y-2">
                                        <h4 className="text-sm font-semibold text-orange-800 dark:text-orange-300 flex items-center gap-2">
                                            <AlertTriangle className="h-4 w-4" />
                                            Security Warning
                                        </h4>
                                        <ul className="text-xs text-orange-700 dark:text-orange-400 space-y-1 list-disc list-inside">
                                            <li>Anyone with your private key can access your account</li>
                                            <li>Store it in a secure location</li>
                                            <li>If you lose it, you cannot recover your account</li>
                                        </ul>
                                    </div>

                                    {showPrivateKey && (
                                        <div className="space-y-2">
                                            <label className="text-sm font-medium">Your Private Key</label>
                                            <div className="bg-muted p-2 rounded text-xs font-mono break-all">
                                                {getPrivateKey()}
                                            </div>
                                        </div>
                                    )}

                                    <div className="space-y-2">
                                        {!showPrivateKey && (
                                            <Button
                                                variant="outline"
                                                className="w-full justify-start gap-2"
                                                onClick={() => setShowPrivateKey(true)}
                                            >
                                                <Key className="h-4 w-4" />
                                                Show Private Key
                                            </Button>
                                        )}

                                        <Button
                                            variant="outline"
                                            className="w-full justify-start gap-2"
                                            onClick={handleCopyPrivateKey}
                                        >
                                            <Copy className="h-4 w-4" />
                                            {copySuccess ? "✓ Copied!" : "Copy to Clipboard"}
                                        </Button>

                                        <Button
                                            variant="outline"
                                            className="w-full justify-start gap-2"
                                            onClick={handleDownloadPrivateKey}
                                        >
                                            <Download className="h-4 w-4" />
                                            Download as File
                                        </Button>
                                    </div>
                                </div>
                            </DialogContent>
                        </Dialog>

                        <RegisterDialog
                            open={showRegisterDialog}
                            onSuccess={() => {
                                refreshAuth();
                            }}
                        />
                    </div>
                </div>

                {/* Main Content Area */}
                <div className="flex-1 flex flex-col bg-background min-w-0">
                    {/* Channel Header */}
                    <div className="h-12 bg-card border-b border-border flex items-center px-4">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="md:hidden mr-2 -ml-2 text-muted-foreground"
                            onClick={() => setMobileMenuOpen(true)}
                        >
                            <Menu className="h-5 w-5" />
                        </Button>
                        <Hash className="h-5 w-5 text-muted-foreground mr-2" />
                        <h2 className="text-card-foreground font-semibold">
                            {headerTitle}
                        </h2>
                        {headerDescription && (
                            <div className="ml-2 text-xs text-muted-foreground pt-1">
                                {headerDescription}
                            </div>
                        )}
                        <div className="ml-auto flex items-center gap-2 text-xs">
                            {selectedChannelInfo && (
                                <>
                                    {selectedChannelInfo.persist_messages ? (
                                        <span className="flex items-center gap-1 bg-blue-500/20 text-blue-300 px-2 py-1 rounded">
                                            <Database className="h-3 w-3" />
                                            Persistent
                                        </span>
                                    ) : (
                                        <span className="flex items-center gap-1 bg-yellow-500/20 text-yellow-300 px-2 py-1 rounded">
                                            <Zap className="h-3 w-3" />
                                            Temporary
                                        </span>
                                    )}
                                </>
                            )}
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowServerStats(prev => !prev)}
                                className={`h-7 px-3 text-xs font-semibold border border-transparent ${showServerStats ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'text-muted-foreground hover:text-foreground hover:bg-accent'}`}
                                type="button"
                            >
                                <Activity className="h-4 w-4 mr-1" />
                                Server Stats
                            </Button>
                        </div>
                    </div>

                    {/* Content */}
                    <div className="flex-1 overflow-hidden">
                        <div className="h-full flex">
                            {/* Chat Area */}
                            <div
                                className="flex-1 flex flex-col bg-background relative"
                                onDragEnter={handleDragEnter}
                                onDragLeave={handleDragLeave}
                                onDragOver={handleDragOver}
                                onDrop={handleDrop}
                            >
                                {/* Drag Overlay */}
                                {isDragging && selectedChannel && (isAuthenticated || selectedChannelInfo?.allow_guest_uploads) && (
                                    <div className="absolute inset-0 z-50 bg-primary/10 border-4 border-dashed border-primary flex items-center justify-center">
                                        <div className="text-center">
                                            <Upload className="h-16 w-16 mx-auto mb-4 text-primary" />
                                            <p className="text-xl font-semibold text-foreground">Drop files to upload</p>
                                            <p className="text-sm text-muted-foreground mt-2">Release to upload files to this channel</p>
                                        </div>
                                    </div>
                                )}

                                {/* Messages */}
                                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                                    {!selectedChannel ? (
                                        <div className="flex items-center justify-center h-full">
                                            <div className="text-center text-muted-foreground">
                                                <Hash className="h-12 w-12 mx-auto mb-2 opacity-50" />
                                                <p>Select a channel from the left to start chatting.</p>
                                            </div>
                                        </div>
                                    ) : currentMessages.length === 0 ? (
                                        <div className="flex items-center justify-center h-full">
                                            <div className="text-center text-muted-foreground">
                                                <Hash className="h-12 w-12 mx-auto mb-2 opacity-50" />
                                                <p>No messages yet. Start the conversation!</p>
                                            </div>
                                        </div>
                                    ) : (
                                        currentMessages.map((message) => {
                                            const msgPubkey = message.pubkey;
                                            const userMeta = msgPubkey ? userMetadataMap.get(msgPubkey) : null;
                                            const isUserAdmin = userMeta?.is_admin || false;
                                            const attachmentPayload = parseAttachmentPayload(message.content);
                                            const attachments = collectAttachments(attachmentPayload);
                                            const hasAttachmentCards = attachmentPayload?.type === "attachment" && attachments.length > 0;

                                            return (
                                                <div
                                                    key={message.id}
                                                    className="flex items-start gap-3 group"
                                                    onContextMenu={(e) => handleMessageContextMenu(e, message)}
                                                >
                                                    <div className={`w-10 h-10 rounded-full ${getAvatarColor(message.nickname)} flex items-center justify-center text-white font-semibold text-sm flex-shrink-0 relative`}>
                                                        {message.nickname.charAt(0).toUpperCase()}
                                                        {/* Verified Badge for signed messages (check for pubkey presence) */}
                                                        {msgPubkey && (
                                                            <div className="absolute -bottom-1 -right-1 bg-background rounded-full p-0.5">
                                                                <CheckCircle2 className="h-3 w-3 text-green-500 fill-green-500/20" />
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-baseline gap-2 mb-1 relative">
                                                            <span className="text-foreground font-semibold text-sm flex items-center gap-1">
                                                                {message.nickname}
                                                                <UserBadge isAdmin={isUserAdmin} isVerified={!!msgPubkey} verifiedVariant="shield" />
                                                            </span>

                                                            {/* Standard timestamp (hidden on hover) */}
                                                            <span className="text-muted-foreground text-xs group-hover:hidden">
                                                                {formatTime(message.timestamp)}
                                                            </span>

                                                            {/* Full details (shown on hover) */}
                                                            <span className="hidden group-hover:flex items-center gap-2 text-xs text-muted-foreground">
                                                                {userMeta?.id && (
                                                                    <span className="font-mono opacity-75">UID: {userMeta.id}</span>
                                                                )}
                                                                <span>{new Date(message.timestamp).toLocaleString()}</span>
                                                            </span>

                                                            {message.edited && (
                                                                <span className="text-xs text-muted-foreground">(edited)</span>
                                                            )}
                                                        </div>
                                                        <div className="text-foreground text-sm break-words space-y-2">
                                                            {hasAttachmentCards ? (
                                                                <>
                                                                    {attachmentPayload?.text && (
                                                                        <div>{renderMessageContent(attachmentPayload.text)}</div>
                                                                    )}
                                                                    <ItemGroup className="gap-3">
                                                                        {attachments.map((attachment, index) => (
                                                                            <AttachmentItem
                                                                                key={attachment.id ?? attachment.filename ?? index}
                                                                                attachment={attachment}
                                                                            />
                                                                        ))}
                                                                    </ItemGroup>
                                                                </>
                                                            ) : (
                                                                renderMessageContent(message.content)
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}

                                    {/* Uploading Files Indicator */}
                                    {uploadingFiles.length > 0 && (
                                        <div className="space-y-2">
                                            {uploadingFiles.map((fileName) => (
                                                <div key={fileName} className="flex items-center gap-2 text-muted-foreground text-sm">
                                                    <FileIcon className="h-4 w-4 animate-pulse" />
                                                    <span>Uploading {fileName}...</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <div ref={messagesEndRef} />
                                </div>

                                {/* Message Input */}
                                <div className="p-4 border-t border-border">
                                    <form onSubmit={handleSendMessage} className="flex gap-2">
                                        {/* File upload */}
                                        {(isAuthenticated || selectedChannelInfo?.allow_guest_uploads) && (
                                            <>
                                                <input
                                                    ref={fileInputRef}
                                                    type="file"
                                                    multiple
                                                    onChange={handleFileSelect}
                                                    className="hidden"
                                                />
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="icon"
                                                    onClick={() => fileInputRef.current?.click()}
                                                    disabled={!connected || !nickname || !selectedChannel}
                                                    title="Upload files"
                                                >
                                                    <Upload className="h-4 w-4" />
                                                </Button>
                                            </>
                                        )}
                                        <Input
                                            type="text"
                                            value={messageInput}
                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMessageInput(e.target.value)}
                                            placeholder={messagePlaceholder}
                                            className="flex-1 bg-background border-input text-foreground placeholder:text-muted-foreground"
                                            disabled={!connected || !nickname || !selectedChannel}
                                        />
                                        <Button type="submit" disabled={!connected || !nickname || !selectedChannel || !messageInput.trim()}>
                                            <Send className="h-4 w-4" />
                                        </Button>
                                    </form>
                                </div>
                            </div>

                            {/* Stats Sidebar */}
                            {showServerStats && (
                                <div className="w-80 bg-card border-l border-border p-4 overflow-y-auto">
                                    <div className="flex items-center justify-between mb-4">
                                        <h3 className="text-card-foreground font-semibold">Server Stats</h3>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                            onClick={() => setShowServerStats(false)}
                                        >
                                            <X className="h-4 w-4" />
                                        </Button>
                                    </div>
                                    <div className="space-y-4">
                                        <Card className="bg-card border-border">
                                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                                <CardTitle className="text-sm font-medium text-card-foreground">
                                                    Total Messages
                                                </CardTitle>
                                                <MessageSquare className="h-4 w-4 text-muted-foreground" />
                                            </CardHeader>
                                            <CardContent>
                                                <div className="text-2xl font-bold text-card-foreground">{totalMessages}</div>
                                                <p className="text-xs text-muted-foreground">
                                                    {currentMessages.length} in this channel
                                                </p>
                                            </CardContent>
                                        </Card>

                                        <Card className="bg-card border-border">
                                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                                <CardTitle className="text-sm font-medium text-card-foreground">
                                                    Active Users
                                                </CardTitle>
                                                <User className="h-4 w-4 text-muted-foreground" />
                                            </CardHeader>
                                            <CardContent>
                                                <div className="text-2xl font-bold text-card-foreground">{activeUsers}</div>
                                                <p className="text-xs text-muted-foreground">
                                                    Unique participants
                                                </p>
                                            </CardContent>
                                        </Card>

                                        <Card className="bg-card border-border">
                                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                                <CardTitle className="text-sm font-medium text-card-foreground">
                                                    Connection
                                                </CardTitle>
                                                <Activity className="h-4 w-4 text-muted-foreground" />
                                            </CardHeader>
                                            <CardContent>
                                                <div className={`text-2xl font-bold ${connected ? 'text-green-400' : 'text-red-400'}`}>
                                                    {connected ? 'Online' : 'Offline'}
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                    NATS WebSocket
                                                </p>
                                            </CardContent>
                                        </Card>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

            </div>

            {/* Context Menus - Positioned at root level to avoid transform/positioning issues */}

            {/* Channel Context Menu */}
            {contextMenu && (
                <div
                    ref={contextMenuRef}
                    className="fixed z-50 w-56 min-w-[8rem] overflow-hidden rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95"
                    style={{
                        top: contextMenu.y,
                        left: contextMenu.x
                    }}
                >
                    <div className="px-2 py-1.5 text-sm font-semibold text-foreground">
                        #{contextMenu.channel.name}
                    </div>
                    <div className="h-px bg-border my-1" />

                    {isPushSupported && (
                        <>
                            {isSubscribedTo(contextMenu.channel.id) ? (
                                <button
                                    className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                                    onClick={() => {
                                        unsubscribePush(contextMenu.channel.id);
                                        setContextMenu(null);
                                    }}
                                    disabled={isPushLoading}
                                >
                                    <Volume2 className="mr-2 h-4 w-4 opacity-50" />
                                    Unsubscribe
                                </button>
                            ) : (
                                    <button
                                        className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                                        onClick={() => {
                                            subscribePush(contextMenu.channel.id);
                                            setContextMenu(null);
                                        }}
                                        disabled={isPushLoading}
                                    >
                                        <Volume2 className="mr-2 h-4 w-4" />
                                        Subscribe
                                    </button>
                            )}
                            <div className="h-px bg-border my-1" />
                        </>
                    )}

                    {isAdmin && (
                        <>
                            <button
                                className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                                onClick={() => openEditDialog(contextMenu.channel)}
                            >
                                <Edit className="mr-2 h-4 w-4" />
                                Edit Channel
                            </button>

                            <button
                                className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                                onClick={() => openBotDialog(contextMenu.channel)}
                            >
                                <Bot className="mr-2 h-4 w-4" />
                                Manage Bots
                            </button>

                            <button
                                className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left"
                                onClick={() => openMemberDialog(contextMenu.channel)}
                            >
                                <Users className="mr-2 h-4 w-4" />
                                Manage Members
                            </button>

                            <div className="h-px bg-border my-1" />
                            <button
                                className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-destructive hover:text-destructive-foreground text-destructive w-full text-left"
                                onClick={() => openDeleteDialog(contextMenu.channel)}
                            >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete Channel
                            </button>
                        </>
                    )}
                    {!isAdmin && !isPushSupported && (
                        <button
                            className="relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground w-full text-left text-muted-foreground cursor-not-allowed"
                            disabled
                        >
                            No actions available
                        </button>
                    )}
                </div>
            )}

            {/* Message Context Menu */}
            {messageContextMenu && (
                <div
                    ref={messageContextMenuRef}
                    className="fixed z-50 w-48 rounded-md border border-border bg-popover shadow-lg py-1"
                    style={{ top: messageContextMenu.y, left: messageContextMenu.x }}
                >
                    <button
                        onClick={() => {
                            if (messageContextMenu.message.nickname === nickname) {
                                openEditMessageDialog();
                            }
                        }}
                        disabled={messageContextMenu.message.nickname !== nickname}
                        className={`flex w-full items-center px-4 py-2 text-sm ${messageContextMenu.message.nickname === nickname
                            ? 'text-popover-foreground hover:bg-accent hover:text-accent-foreground cursor-pointer'
                            : 'text-muted-foreground cursor-not-allowed opacity-50'
                            }`}
                    >
                        <Edit className="mr-2 h-4 w-4" />
                        Edit Message
                    </button>
                    <button
                        onClick={() => {
                            if (messageContextMenu.message.nickname === nickname) {
                                handleDeleteMessage(messageContextMenu.message);
                            }
                        }}
                        disabled={messageContextMenu.message.nickname !== nickname}
                        className={`flex w-full items-center px-4 py-2 text-sm ${messageContextMenu.message.nickname === nickname
                            ? 'text-destructive hover:bg-destructive/10 cursor-pointer'
                            : 'text-muted-foreground cursor-not-allowed opacity-50'
                            }`}
                    >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete Message
                    </button>
                </div>
            )}
        </>
    );
}
