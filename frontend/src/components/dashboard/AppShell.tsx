import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import ChannelHeader from "./ChannelHeader";
import ChatArea from "./ChatArea";
import StatsSidebar from "./StatsSidebar";
import { UserRegistrationDialog } from "@/components/UserRegistrationDialog";
import { LayoutDashboard, Menu, X } from "lucide-react";
import { useDashboardStore } from "@/store/dashboardStore";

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
        showServerStats
    } = useDashboardStore();

    const [sidebarOpen, setSidebarOpen] = useState(true);

    const handleMobileMenuClick = () => {
        // Mobile menu logic - toggle mobile menu state
    };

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
                <UserRegistrationDialog open={true} onOpenChange={() => {}} />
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
                    title="Dashboard"
                    description="Welcome to NiteChat"
                    selectedChannelInfo={null}
                    showServerStats={showServerStats}
                    onToggleServerStats={() => {
                        // Toggle server stats
                    }}
                />

                {/* Content Area */}
                <div className="flex-1 flex overflow-hidden">
                    {/* Chat Area */}
                    <div className="flex-1 flex flex-col">
                        <ChatArea
                            isDragging={false}
                            selectedChannel={null}
                            isAuthenticated={authState.isAuthenticated}
                            selectedChannelInfo={null}
                            onDragEnter={() => {}}
                            onDragLeave={() => {}}
                            onDragOver={() => {}}
                            onDrop={() => {}}
                            currentMessages={[]}
                            uploadingFiles={[]}
                            userMetadataMap={new Map()}
                            onMessageContextMenu={() => {}}
                            fileInputRef={useRef(null)}
                            onFileSelect={() => {}}
                            onSendMessage={() => {}}
                            messageInput=""
                            onMessageInputChange={() => {}}
                            messagePlaceholder="Type a message..."
                            connected={true}
                            nickname=""
                            onLoadMoreMessages={async () => []}
                        />
                    </div>

                    {/* Stats Sidebar */}
                    {showServerStats && (
                        <div className="w-80 border-l bg-card">
                            <StatsSidebar
                                open={showServerStats}
                                onClose={() => {}}
                                totalMessages={0}
                                currentChannelMessages={0}
                                activeUsers={0}
                                connected={true}
                            />
                        </div>
                    )}
                </div>
            </div>

            {/* Context Menus */}
            {/* <ChannelContextMenu /> */}
            {/* <MessageContextMenu /> */}

            {/* Children (for overlays, modals, etc.) */}
            {children}
        </div>
    );
}