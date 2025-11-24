import { ChannelMemberDialog } from "@/components/ChannelMemberDialog";
import BotManagementDialog from "@/components/dashboard/BotManagementDialog";
import SmartChannelList from "@/components/dashboard/SmartChannelList";
import CreateChannelDialog from "@/components/dashboard/CreateChannelDialog";
import CreateDMDialog from "@/components/dashboard/CreateDMDialog";
import DeleteChannelDialog from "@/components/dashboard/DeleteChannelDialog";
import EditChannelDialog from "@/components/dashboard/EditChannelDialog";
import EditMessageDialog from "@/components/dashboard/EditMessageDialog";
import SidebarFooter from "@/components/dashboard/SidebarFooter";
import { Button } from "@/components/ui/button";
import type { Channel } from "@/hooks/useNatsClient";
import type { UserChannel, Conversation } from "@/lib/api";
import { X, MessageSquare, Bookmark } from "lucide-react";
import type { BotConfig } from "@/components/dashboard/types";
import { useState } from "react";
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
    onRefreshChannels: () => void;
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
    isAuthenticated,
    onRefreshChannels
}: ChannelSidebarProps) {

    // DM dialog state
    const [dmDialogOpen, setDmDialogOpen] = useState(false);

    // Handle DM created
    const handleDMCreated = async (dm: Conversation) => {
        // This will trigger a refresh of the channels in the parent component
        setDmDialogOpen(false);

        if (!dm?.id) {
            console.error('DM created without valid ID:', dm);
            return;
        }

        // Try to select the channel immediately
        const trySelectChannel = async (retryCount = 0): Promise<boolean> => {
            try {
                // First refresh the channels to ensure we have the latest data
                await onRefreshChannels();

                // Attempt to select the channel
                onSelectChannel(dm.id);
                onCloseMobileMenu();
                return true;
            } catch (error) {
                console.error(`Failed to select DM channel (attempt ${retryCount + 1}):`, error);

                // If we've tried less than 3 times, wait a bit and retry
                if (retryCount < 2) {
                    // Exponential backoff: 100ms, 200ms, 400ms
                    const delay = Math.pow(2, retryCount) * 100;
                    await new Promise(resolve => setTimeout(resolve, delay));
                    return trySelectChannel(retryCount + 1);
                }

                // Final attempt: try without refresh
                try {
                    onSelectChannel(dm.id);
                    onCloseMobileMenu();
                    return true;
                } catch (finalError) {
                    console.error('Final attempt to select DM channel failed:', finalError);
                    return false;
                }
            }
        };

        try {
            const success = await trySelectChannel();
            if (!success) {
                console.error('Failed to select DM channel after multiple attempts:', dm.id);
                // Could show user-facing error here
            }
        } catch (error) {
            console.error('Unexpected error in DM channel selection:', error);
        }
    };

    // Handle Saved Messages selected
    const handleSavedMessagesSelected = () => {
        // Select Saved Messages only if it already exists (avoid auto-creating to prevent backend 500)
        const saved = channels.find(ch => ch.type === 'owner' || ch.name === 'Saved Messages');
        if (saved) {
            onSelectChannel(saved.id);
            onCloseMobileMenu();
        } else {
            // Inform user without triggering a create
            setErrorMessage('Saved Messages not found. Please contact admin to enable or create it.');
        }
    };

    // Go to Saved Messages (no implicit creation)
    const handleGotoSavedMessages = () => {
        setErrorMessage("");
        const saved = channels.find(ch => ch.type === 'owner' || ch.name === 'Saved Messages');
        if (saved) {
            onSelectChannel(saved.id);
            onCloseMobileMenu();
        } else {
            setErrorMessage('Saved Messages not found for this account.');
        }
    };
    return (
        <div
            className={`
                    fixed inset-y-0 left-0 z-50 w-72 bg-sidebar border-r border-sidebar-border flex flex-col h-full transition-transform duration-200 ease-in-out
                    md:translate-x-0 md:relative md:w-60 md:flex
                    ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
                `}
        >
            {/* Channel Categories */}
            <div className="h-12 border-b border-sidebar-border flex items-center justify-between px-4">
                <h3 className="text-sidebar-foreground font-semibold text-sm uppercase tracking-wide">Channels</h3>
                <div className="flex items-center gap-1">
                    {isAuthenticated && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 text-muted-foreground hover:text-sidebar-foreground"
                            onClick={() => setDmDialogOpen(true)}
                            title="Start Direct Message"
                        >
                            <MessageSquare className="h-4 w-4" />
                        </Button>
                    )}
                    {isAuthenticated && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 text-muted-foreground hover:text-sidebar-foreground"
                            onClick={handleGotoSavedMessages}
                            title="Go to Saved Messages"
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

                {/* Create DM Dialog */}
                <CreateDMDialog
                    open={dmDialogOpen}
                    onOpenChange={setDmDialogOpen}
                    onDMCreated={handleDMCreated}
                    onSavedMessagesSelected={handleSavedMessagesSelected}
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
                    isAuthenticated={isAuthenticated}
                    enableUserSorting={enableUserSorting}
                    userChannels={userChannels}
                    isLoadingUserChannels={isLoadingUserChannels}
                    onChannelsReorder={onChannelsReorder}
                />
            </div>

            <SidebarFooter {...sidebarFooterProps} />
        </div>
    );
}
