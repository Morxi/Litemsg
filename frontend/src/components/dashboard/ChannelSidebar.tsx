import { ChannelMemberDialog } from "@/components/ChannelMemberDialog";
import BotManagementDialog from "@/components/dashboard/BotManagementDialog";
import CreateChannelDialog from "@/components/dashboard/CreateChannelDialog";
import DeleteChannelDialog from "@/components/dashboard/DeleteChannelDialog";
import EditChannelDialog from "@/components/dashboard/EditChannelDialog";
import EditMessageDialog from "@/components/dashboard/EditMessageDialog";
import LeaveChannelDialog from "@/components/dashboard/LeaveChannelDialog";
import { SavedMessageProvider } from "@/components/dashboard/SavedMessageManager";
import SidebarFooter from "@/components/dashboard/SidebarFooter";
import SmartChannelList from "@/components/dashboard/SmartChannelList";
import type { BotConfig } from "@/components/dashboard/types";
import { Button } from "@/components/ui/button";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import type { Channel } from "@/hooks/useNatsClient";
import type { UserChannel } from "@/lib/api";
import { Bookmark, Globe, X } from "lucide-react";
import type { ComponentProps, MouseEvent } from "react";

interface ChannelSidebarProps {
    mobileMenuOpen: boolean;
    onCloseMobileMenu: () => void;
    isAdmin: boolean;
    channelDialogOpen: boolean;
    setChannelDialogOpen: (open: boolean) => void;
    newChannelName: string;
    setNewChannelName: (value: string) => void;
    newChannelDescription: string;
    setNewChannelDescription: (value: string) => void;
    persistMessages: boolean;
    setPersistMessages: (value: boolean) => void;
    maxAge: number;
    setMaxAge: (value: number) => void;
    maxMsgs: number;
    setMaxMsgs: (value: number) => void;
    errorMessage: string;
    setErrorMessage: (value: string) => void;
    onCreateChannel: () => Promise<void>;
    deleteChannelDialogOpen: boolean;
    setDeleteChannelDialogOpen: (open: boolean) => void;
    channelToDelete: Channel | null;
    onDeleteChannel: () => Promise<void>;
    onCancelDeleteChannel: () => void;
    leaveChannelDialogOpen: boolean;
    setLeaveChannelDialogOpen: (open: boolean) => void;
    channelToLeave: Channel | null;
    onLeaveChannel: () => Promise<void>;
    onCancelLeaveChannel: () => void;
    memberDialogOpen: boolean;
    setMemberDialogOpen: (open: boolean) => void;
    manageMemberChannel: Channel | null;
    botDialogOpen: boolean;
    setBotDialogOpen: (open: boolean) => void;
    botManageChannel: Channel | null;
    bots: BotConfig[];
    createBotDialogOpen: boolean;
    setCreateBotDialogOpen: (open: boolean) => void;
    newBotName: string;
    setNewBotName: (value: string) => void;
    newBotDescription: string;
    setNewBotDescription: (value: string) => void;
    botError: string;
    setBotError: (value: string) => void;
    onCreateBot: () => void;
    onDeleteBot: (botId: string) => void;
    onToggleBot: (botId: string, enabled: boolean) => void;
    onRegenerateToken: (botId: string) => void;
    copyToClipboard: (text: string) => void;
    editMessageDialogOpen: boolean;
    setEditMessageDialogOpen: (open: boolean) => void;
    editMessageContent: string;
    setEditMessageContent: (value: string) => void;
    onEditMessage: () => void;
    editChannelDialogOpen: boolean;
    setEditChannelDialogOpen: (open: boolean) => void;
    editChannelId: string | null;
    editChannelDescription: string;
    setEditChannelDescription: (value: string) => void;
    editPersistMessages: boolean;
    setEditPersistMessages: (value: boolean) => void;
    onUpdateChannel: () => Promise<void>;
    channels: Channel[];
    selectedChannel: string | null;
    onSelectChannel: (channelId: string) => void;
    onContextMenu: (e: MouseEvent, channel: Channel) => void;
    unreadCounts: Map<string, number>;
    isSubscribedTo: (channelId: string) => boolean;
    sidebarFooterProps: ComponentProps<typeof SidebarFooter>;

    // User channel sorting props
    enableUserSorting: boolean;
    userChannels: UserChannel[];
    isLoadingUserChannels: boolean;
    onChannelsReorder: (channels: UserChannel[]) => void;
    isAuthenticated: boolean;
}

export default function ChannelSidebar({
    mobileMenuOpen,
    onCloseMobileMenu,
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
    onCreateChannel,
    deleteChannelDialogOpen,
    setDeleteChannelDialogOpen,
    channelToDelete,
    onDeleteChannel,
    onCancelDeleteChannel,
    leaveChannelDialogOpen,
    setLeaveChannelDialogOpen,
    channelToLeave,
    onLeaveChannel,
    onCancelLeaveChannel,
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
    onCreateBot,
    onDeleteBot,
    onToggleBot,
    onRegenerateToken,
    copyToClipboard,
    editMessageDialogOpen,
    setEditMessageDialogOpen,
    editMessageContent,
    setEditMessageContent,
    onEditMessage,
    editChannelDialogOpen,
    setEditChannelDialogOpen,
    editChannelId,
    editChannelDescription,
    setEditChannelDescription,
    editPersistMessages,
    setEditPersistMessages,
    onUpdateChannel,
    channels,
    selectedChannel,
    onSelectChannel,
    onContextMenu,
    unreadCounts,
    isSubscribedTo,
    sidebarFooterProps,
    enableUserSorting,
    userChannels,
    isLoadingUserChannels,
    onChannelsReorder = () => {},
    isAuthenticated
}: ChannelSidebarProps) {

    return (
        <ErrorBoundary>
            <SavedMessageProvider>
                <div
                className={`
                        fixed inset-y-0 left-0 z-50 w-72 bg-sidebar border-r border-sidebar-border flex flex-col h-full transition-transform duration-200 ease-in-out
                        md:translate-x-0 md:relative md:w-60 md:flex
                        ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
                    `}
            >
                <>
                    {/* Channel Categories */}
                    <div className="h-12 border-b border-sidebar-border flex items-center justify-between px-4">
                        <h3 className="text-sidebar-foreground font-semibold text-sm uppercase tracking-wide">Channels</h3>
                        <div className="flex items-center gap-1">
                            {/* Discover button - show to all users */}
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 w-6 p-0 text-muted-foreground hover:text-sidebar-foreground"
                                onClick={() => {
                                    onSelectChannel("discover");
                                    if (mobileMenuOpen) {
                                        onCloseMobileMenu();
                                    }
                                }}
                                title="Discover Channels"
                            >
                                <Globe className="h-4 w-4" />
                            </Button>

                            {/* Saved Messages button - show only to authenticated users */}
                            {isAuthenticated && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 w-6 p-0 text-muted-foreground hover:text-sidebar-foreground"
                                    onClick={() => {
                                        onSelectChannel("saved-messages");
                                        if (mobileMenuOpen) {
                                            onCloseMobileMenu();
                                        }
                                    }}
                                    title="Saved Messages"
                                >
                                    <Bookmark className="h-4 w-4" />
                                </Button>
                            )}

                            {isAdmin && (
                        <CreateChannelDialog
                            open={channelDialogOpen}
                            onOpenChange={setChannelDialogOpen}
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
                            onCreateChannel={onCreateChannel}
                            isAdmin={isAdmin}
                        />
                    )}

                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 md:hidden text-muted-foreground hover:text-sidebar-foreground"
                        onClick={onCloseMobileMenu}
                    >
                        <X className="h-4 w-4" />
                    </Button>
                </div>

                {/* Delete Channel Confirmation Dialog */}
                <DeleteChannelDialog
                    open={deleteChannelDialogOpen}
                    onOpenChange={setDeleteChannelDialogOpen}
                    channelToDelete={channelToDelete}
                    onDeleteChannel={onDeleteChannel}
                    onCancel={onCancelDeleteChannel}
                />

                {/* Leave Channel Confirmation Dialog */}
                <LeaveChannelDialog
                    open={leaveChannelDialogOpen}
                    onOpenChange={setLeaveChannelDialogOpen}
                    channelToLeave={channelToLeave}
                    onLeaveChannel={onLeaveChannel}
                    onCancel={onCancelLeaveChannel}
                />

                {/* Channel Member Dialog */}
                <ChannelMemberDialog
                    open={memberDialogOpen}
                    onOpenChange={setMemberDialogOpen}
                    channel={manageMemberChannel}
                />

                <BotManagementDialog
                    open={botDialogOpen}
                    onOpenChange={setBotDialogOpen}
                    botManageChannel={botManageChannel}
                    bots={bots}
                    createBotDialogOpen={createBotDialogOpen}
                    onCreateBotDialogOpen={setCreateBotDialogOpen}
                    newBotName={newBotName}
                    setNewBotName={setNewBotName}
                    newBotDescription={newBotDescription}
                    setNewBotDescription={setNewBotDescription}
                    botError={botError}
                    setBotError={setBotError}
                    onCreateBot={onCreateBot}
                    onDeleteBot={onDeleteBot}
                    onToggleBot={onToggleBot}
                    onRegenerateToken={onRegenerateToken}
                    onCopyToClipboard={copyToClipboard}
                />

                <EditMessageDialog
                    open={editMessageDialogOpen}
                    onOpenChange={setEditMessageDialogOpen}
                    editMessageContent={editMessageContent}
                    setEditMessageContent={setEditMessageContent}
                    onEditMessage={onEditMessage}
                />

                <EditChannelDialog
                    open={editChannelDialogOpen}
                    onOpenChange={setEditChannelDialogOpen}
                    editChannelId={editChannelId}
                    editChannelDescription={editChannelDescription}
                    setEditChannelDescription={setEditChannelDescription}
                    editPersistMessages={editPersistMessages}
                    setEditPersistMessages={setEditPersistMessages}
                    errorMessage={errorMessage}
                    channels={channels}
                    onUpdateChannel={onUpdateChannel}
                />

                            </div>

            <div className="flex-1 overflow-y-auto">
                <SmartChannelList
                    channels={channels}
                    selectedChannel={selectedChannel}
                    onSelectChannel={onSelectChannel}
                    onContextMenu={onContextMenu}
                    onMobileMenuClose={onCloseMobileMenu}
                    unreadCounts={unreadCounts}
                    isSubscribedTo={isSubscribedTo}
                    enableUserSorting={enableUserSorting}
                    userChannels={userChannels}
                    isLoadingUserChannels={isLoadingUserChannels}
                    onChannelsReorder={onChannelsReorder}
                />
                    </div>

                    <SidebarFooter {...sidebarFooterProps} />
                </>
            </div>
            </SavedMessageProvider>
        </ErrorBoundary>
    );
}
