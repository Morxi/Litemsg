import RegisterDialog from "@/components/RegisterDialog";
import { UserAvatar } from "@/components/UserAvatar";
import { UserBadge } from "@/components/UserBadge";
import AvatarSettingsDialog from "@/components/dashboard/AvatarSettingsDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { Channel } from "@/hooks/useNatsClient";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, Copy, Download, Key, LogOut, MessageSquare, Settings, User } from "lucide-react";
import { useState, useEffect } from "react";
import type { Location } from "react-router-dom";
import { Link } from "react-router-dom";
import { ThemeCustomizer } from "../theme-customizer";

interface SidebarFooterProps {
    isSettingsOpen: boolean;
    setIsSettingsOpen: (open: boolean) => void;
    isExportKeyOpen: boolean;
    setIsExportKeyOpen: (open: boolean) => void;
    showPrivateKey: boolean;
    setShowPrivateKey: (show: boolean) => void;
    copySuccess: boolean;
    showRegisterDialog: boolean;
    nickname?: string | null;
    avatar?: string | null;
    isAuthenticated: boolean;
    isAdmin: boolean;
    userId?: string | null;
    hasLocalKeys: boolean;
    connected: boolean;
    selectedChannel?: string | null;
    selectedChannelInfo?: Channel | null;
    isPushSupported: boolean;
    isSubscribedTo: (channelId: string) => boolean;
    subscribePush: (channelId: string) => void;
    unsubscribePush: (channelId: string) => void;
    isPushLoading: boolean;
    location: Location;
    refreshAuth: () => void;
    logout: () => void;
    getPrivateKey: () => string | null;
    handleCopyPrivateKey: () => Promise<void>;
    handleDownloadPrivateKey: () => void;
    navItems: { href: string; label: string; icon: LucideIcon }[];
    updateAvatar: (avatarUrl: string | null) => Promise<void>;
    autoSwitchOnNewMessage: boolean;
    toggleAutoSwitch: () => void;
}

export default function SidebarFooter({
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
    selectedChannelInfo,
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
}: SidebarFooterProps) {
    const [isAvatarDialogOpen, setIsAvatarDialogOpen] = useState(false);
    const [isThemeCustomizerOpen, setIsThemeCustomizerOpen] = useState(false);

    // Effect to control dialog overlay opacity
    useEffect(() => {
        const handleOverlayOpacity = () => {
            const overlays = document.querySelectorAll('[data-radix-dialog-overlay]');
            overlays.forEach((overlay) => {
                if (isThemeCustomizerOpen) {
                    (overlay as HTMLElement).style.backgroundColor = 'rgba(0, 0, 0, 0.02)';
                } else {
                    (overlay as HTMLElement).style.backgroundColor = '';
                }
            });
        };

        if (isSettingsOpen) {
            const observer = new MutationObserver(handleOverlayOpacity);
            observer.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['data-radix-dialog-overlay']
            });

            // Initial check
            setTimeout(handleOverlayOpacity, 0);

            return () => observer.disconnect();
        }

        return undefined;
    }, [isThemeCustomizerOpen, isSettingsOpen]);

    // Close ThemeCustomizer when Settings dialog closes
    useEffect(() => {
        if (!isSettingsOpen && isThemeCustomizerOpen) {
            setIsThemeCustomizerOpen(false);
        }
    }, [isSettingsOpen, isThemeCustomizerOpen]);

    return (
        <div className={`px-2 py-2.5 border-t border-sidebar-border bg-sidebar ${isThemeCustomizerOpen ? 'theme-customizer-open' : ''}`}>
            <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
                <DialogTrigger asChild>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground gap-2 w-full justify-start h-auto py-2 px-2"
                    >
                        {nickname ? (
                            <UserAvatar name={nickname} src={avatar ?? null} size="sm">
                                <div
                                    className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-sidebar ${connected ? 'bg-green-500' : 'bg-gray-400'}`}
                                    title={connected ? 'Online' : 'Offline'}
                                />
                            </UserAvatar>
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

                        <div className="rounded-md border border-border p-3 space-y-3">
                            <div className="flex items-center gap-3">
                                <UserAvatar name={nickname || "Guest"} src={avatar ?? null} size="sm" />
                                <div>
                                    <p className="text-sm font-medium">Avatar</p>
                                    <p className="text-xs text-muted-foreground">
                                        Customize how other users see you in chat
                                    </p>
                                </div>
                            </div>
                            <Button
                                variant="outline"
                                className="w-full"
                                onClick={() => setIsAvatarDialogOpen(true)}
                            >
                                Manage Avatar
                            </Button>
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

                            {/* Auto-switch on new message */}
                            {isAuthenticated && (
                                <div className="flex items-center justify-between px-3 py-2 rounded-md border border-border bg-muted/30">
                                    <div className="flex items-center gap-2">
                                        <div className="bg-green-500/10 p-1.5 rounded-md">
                                            <MessageSquare className="h-4 w-4 text-green-500" />
                                        </div>
                                        <div className="flex flex-col">
                                            <span className="text-sm font-medium">Auto-switch</span>
                                            <span className="text-xs text-muted-foreground">
                                                Switch to channel on new DM
                                            </span>
                                        </div>
                                    </div>
                                    <Switch
                                        checked={autoSwitchOnNewMessage}
                                        onCheckedChange={toggleAutoSwitch}
                                    />
                                </div>
                            )}

                            <ThemeCustomizer
                            onStateChange={setIsThemeCustomizerOpen}
                        >
                                <Button
                                    variant="outline"
                                    className="w-full justify-start gap-2"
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
                                Destory Local User Session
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

            <AvatarSettingsDialog
                open={isAvatarDialogOpen}
                onOpenChange={setIsAvatarDialogOpen}
                currentAvatar={avatar ?? null}
                nickname={nickname ?? null}
                updateAvatar={updateAvatar}
                onNicknameUpdate={() => {
                    // Refresh authentication to get updated user data
                    refreshAuth();
                }}
            />
        </div>
    );
}
