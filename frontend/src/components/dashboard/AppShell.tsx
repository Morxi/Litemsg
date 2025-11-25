import { useState, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import ChannelHeader from "./ChannelHeader";
import ChatArea from "./ChatArea";
import StatsSidebar from "./StatsSidebar";
import NavigationTabs from "./NavigationTabs";
import { UserRegistrationDialog } from "@/components/UserRegistrationDialog";
import { LayoutDashboard, Menu, X, Users, Bookmark, Settings } from "lucide-react";
import { useDashboardStore } from "@/store/dashboardStore";
import { useChannelTypeInfo } from "@/hooks/useChannelTypeInfo";
import type { ExplicitChannelType } from "@/hooks/useChannelInfo";
import type { ChannelType } from "./ChatArea";

interface AppShellProps {
    children?: React.ReactNode;
    authState: {
        isAuthenticated: boolean;
        isGuest: boolean;
        isLoading: boolean;
        userRegistrationRequired: any;
    };
}

export function AppShell({ children, authState }: AppShellProps) {
    const {
        showServerStats,
        isDragging,
        selectedChannel,
        messageInput,
        setMessageInput,
        uploadingFiles,
        userMetadataMap,
        fileInputRef,
        messagePlaceholder,
        connected,
        nickname,
        onLoadMoreMessages
    } = useDashboardStore();

    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [activeTab, setActiveTab] = useState('chat');

    const handleMobileMenuClick = () => {
        // Mobile menu logic - toggle mobile menu state
    };

    // Chat area event handlers
    const handleDragEnter = useCallback((e: DragEvent) => {
        e.preventDefault();
        // Handle drag enter
    }, []);

    const handleDragLeave = useCallback((e: DragEvent) => {
        e.preventDefault();
        // Handle drag leave
    }, []);

    const handleDragOver = useCallback((e: DragEvent) => {
        e.preventDefault();
        // Handle drag over
    }, []);

    const handleDrop = useCallback((e: DragEvent) => {
        e.preventDefault();
        // Handle drop
    }, []);

    const handleMessageContextMenu = useCallback((e: MouseEvent, message: any) => {
        // Handle message context menu
    }, []);

    const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        // Handle file select
    }, []);

    const handleSendMessage = useCallback((e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        // Handle send message
    }, []);

    // Use the channel type info hook to get proper channel detection
    const channelTypeInfo = useChannelTypeInfo({
        selectedChannel,
        isAuthenticated: authState.isAuthenticated,
    });

    if (authState.isLoading) {
        return (
            <div className="flex items-center justify-center h-screen bg-background">
                <div className="text-lg">Loading...</div>
            </div>
        );
    }

    // Show registration dialog if user registration is required
    if (authState.userRegistrationRequired?.required) {
        return (
            <div className="flex items-center justify-center h-screen bg-background">
                <div className="text-center">
                    <LayoutDashboard className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
                    <h2 className="text-xl font-semibold mb-2">Account Required</h2>
                    <p className="text-muted-foreground">
                        Please register to access the application.
                    </p>
                </div>
                <UserRegistrationDialog open={true} onOpenChange={() => { }} />
            </div>
        );
    }

    if (!authState.isAuthenticated && !authState.isGuest) {
        return (
            <div className="flex items-center justify-center h-screen bg-background">
                <div className="text-center">
                    <h2 className="text-xl font-semibold mb-4">Authentication Required</h2>
                    <p className="text-muted-foreground">
                        Please authenticate or continue as guest to access the application.
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex h-screen bg-background">
            {/* Mobile Menu Button */}
            <Button
                variant="ghost"
                size="icon"
                className="fixed top-4 left-4 z-50 md:hidden"
                onClick={handleMobileMenuClick}
            >
                <Menu className="h-4 w-4" />
            </Button>

            {/* Sidebar */}
            <div className={`${sidebarOpen ? 'w-80' : 'w-0'} transition-all duration-300 flex-shrink-0 border-r bg-card`}>
                {sidebarOpen && (
                    <>
                        <div className="flex items-center justify-between p-4 border-b">
                            <h2 className="font-semibold">Channels</h2>
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setSidebarOpen(false)}
                            >
                                <X className="h-4 w-4" />
                            </Button>
                        </div>
                        {/* <ChannelSidebar /> */}
                    </>
                )}
            </div>

            {/* Main Content */}
            <div className="flex-1 flex flex-col min-w-0">
                {/* Header */}
                <ChannelHeader
                    onMobileMenuClick={handleMobileMenuClick}
                    title="Chat"
                    description="Real-time messaging"
                    selectedChannelInfo={null}
                    showServerStats={showServerStats}
                    onToggleServerStats={() => {
                        // Toggle server stats
                    }}
                />

                {/* Chat Area */}
                <div className="flex-1 flex flex-col">
                    <ChatArea
                        isDragging={isDragging}
                        selectedChannel={selectedChannel}
                        isAuthenticated={authState.isAuthenticated}
                        initialChannelInfo={null}
                        channelType={channelTypeInfo.uiType}
                        explicitChannelType={channelTypeInfo.apiType}
                        onDragEnter={handleDragEnter}
                        onDragLeave={handleDragLeave}
                        onDragOver={handleDragOver}
                        onDrop={handleDrop}
                        currentMessages={[]} // This would come from messages store in a real implementation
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
                        nickname={nickname || undefined}
                        onLoadMoreMessages={onLoadMoreMessages}
                    />
                </div>

                {/* Stats Sidebar - only show on chat tab */}
                {showServerStats && activeTab === 'chat' && (
                    <div className="w-80 border-l bg-card">
                        <StatsSidebar
                            open={showServerStats}
                            onClose={() => { }}
                            totalMessages={0}
                            currentChannelMessages={0}
                            activeUsers={0}
                            connected={true}
                        />
                    </div>
                )}
            </div>

            {/* Context Menus */}
            {/* <ChannelContextMenu /> */}
            {/* <MessageContextMenu /> */}

            {/* Children (for overlays, modals, etc.) */}
            {children}
        </div>
    );
}