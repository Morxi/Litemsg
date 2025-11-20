import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Activity, MessageSquare, User, X } from "lucide-react";

interface StatsSidebarProps {
    open: boolean;
    onClose: () => void;
    totalMessages: number;
    currentChannelMessages: number;
    activeUsers: number;
    connected: boolean;
}

export default function StatsSidebar({
    open,
    onClose,
    totalMessages,
    currentChannelMessages,
    activeUsers,
    connected
}: StatsSidebarProps) {
    if (!open) return null;

    return (
        <div className="w-80 bg-card border-l border-border p-4 overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
                <h3 className="text-card-foreground font-semibold">Server Stats</h3>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-foreground"
                    onClick={onClose}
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
                            {currentChannelMessages} in this channel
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
    );
}
