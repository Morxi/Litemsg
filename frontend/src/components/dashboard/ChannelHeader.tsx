import { Button } from "@/components/ui/button";
import { Activity, Database, Hash, Menu, Zap, User, Lock, Bookmark } from "lucide-react";
import { memo } from "react";
import type { Channel } from "@/hooks/useNatsClient";

interface ChannelHeaderProps {
    onMobileMenuClick: () => void;
    title: string;
    description?: string;
    selectedChannelInfo?: Channel | null;
    showServerStats: boolean;
    onToggleServerStats: () => void;
}

function ChannelHeader({
    onMobileMenuClick,
    title,
    description,
    selectedChannelInfo,
    showServerStats,
    onToggleServerStats
}: ChannelHeaderProps) {
    // Determine channel icon based on type
    const ChannelIcon = (() => {
        if (!selectedChannelInfo && title === 'Saved Messages') return Bookmark;
        if (selectedChannelInfo?.type === 'dm' || selectedChannelInfo?.type === 'conversation') return User;
        if (selectedChannelInfo?.is_private) return Lock;
        if (selectedChannelInfo?.type === 'owner') return Bookmark;
        return Hash;
    })();

    return (
        <div className="h-12 bg-card border-b border-border flex items-center px-4">
            <Button
                variant="ghost"
                size="icon"
                className="md:hidden mr-2 -ml-2 text-muted-foreground"
                onClick={onMobileMenuClick}
            >
                <Menu className="h-5 w-5" />
            </Button>
            <ChannelIcon className="h-5 w-5 text-muted-foreground mr-2" />
            <h2 className="text-card-foreground font-semibold">
                {title}
            </h2>
            {description && (
                <div className="ml-2 text-xs text-muted-foreground pt-1">
                    {description}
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
                    onClick={onToggleServerStats}
                    className={`h-7 px-3 text-xs font-semibold border border-transparent ${
                        showServerStats
                            ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                            : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                    }`}
                    type="button"
                >
                    <Activity className="h-4 w-4 mr-1" />
                    Server Stats
                </Button>
            </div>
        </div>
    );
}

const MemoizedChannelHeader = memo(ChannelHeader);
export default MemoizedChannelHeader;
