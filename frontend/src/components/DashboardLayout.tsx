import { ThemeCustomizer } from "@/components/theme-customizer";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { useCryptoAuth } from "@/context/CryptoAuthContext";
import { getPrivateKey } from "@/lib/crypto";
import { cn } from "@/lib/utils";
import { AlertTriangle, Copy, Download, Key, LayoutDashboard, LogOut, Server, Settings, User } from "lucide-react";
import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import RegisterDialog from "./RegisterDialog";
import { Button } from "./ui/button";

export default function DashboardLayout() {
    const { isAuthenticated, hasLocalKeys, isGuest, nickname, logout, isLoading, refreshAuth } = useCryptoAuth();
    const location = useLocation();
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isExportKeyOpen, setIsExportKeyOpen] = useState(false);
    const [showPrivateKey, setShowPrivateKey] = useState(false);
    const [copySuccess, setCopySuccess] = useState(false);

    if (isLoading) {
        return <div className="flex h-screen items-center justify-center bg-background text-foreground">Loading...</div>;
    }

    const showRegisterDialog = !isAuthenticated && !isGuest;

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
        a.download = `litemsg-private-key-${nickname}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    return (
        <div className="flex h-screen bg-background text-foreground">
            {/* Server List (Discord-style left sidebar) */}
            <aside className="w-16 bg-sidebar border-r border-sidebar-border flex flex-col items-center py-3 space-y-2 text-sidebar-foreground">
                <div className="w-12 h-12 bg-primary rounded-2xl flex items-center justify-center mb-2 shadow-sm">
                    <span className="text-primary-foreground font-bold text-lg">L</span>
                </div>
                <div className="w-8 h-px bg-sidebar-border"></div>
                {/* Additional server icons can be added here */}
            </aside>

            {/* Main Content Area */}
            <main className="flex-1 flex flex-col bg-background/50">
                {/* Top Bar */}
                <header className="h-12 bg-background border-b border-border flex items-center px-4 sticky top-0 z-10 justify-between">
                    <h1 className="text-foreground text-lg font-semibold">LiteMsg</h1>
                    <div className="flex items-center gap-2">
                        <ThemeCustomizer>
                            <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full text-muted-foreground hover:text-foreground">
                                <Settings className="h-[1.2rem] w-[1.2rem]" />
                                <span className="sr-only">Customize theme</span>
                            </Button>
                        </ThemeCustomizer>
                    </div>
                </header>

                {/* Content */}
                <div className="flex-1 overflow-hidden">
                    <Outlet />
                </div>

                {/* Bottom User Info */}
                <div className="h-14 bg-sidebar border-t border-sidebar-border flex items-center justify-start px-4">
                    <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
                        <DialogTrigger asChild>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground gap-2 w-full justify-start"
                            >
                                <User className="h-4 w-4" />
                                <div className="flex flex-col items-start">
                                    <span className="text-sm font-medium leading-none">{nickname}</span>
                                    <span className="text-xs text-muted-foreground">
                                        {isAuthenticated ? "Secure Account" : "Guest User"}
                                    </span>
                                </div>
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="max-w-md bg-card text-card-foreground border-border">
                            <div className="space-y-4">
                                <div>
                                    <h3 className="text-lg font-semibold">Settings</h3>
                                    <p className="text-sm text-muted-foreground">Manage your account and preferences</p>
                                </div>

                                <div className="space-y-2">
                                    <div className="flex items-center gap-2">
                                        <User className="h-4 w-4 text-muted-foreground" />
                                        <p className="text-sm font-medium">{nickname}</p>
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
                                    Your private key is the only way to access your account. Keep it safe and never share it with anyone.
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
                                        <li>Store it in a secure location (password manager, encrypted file)</li>
                                        <li>Never send it via email or messaging apps</li>
                                        <li>If you lose it, you cannot recover your account</li>
                                    </ul>
                                </div>

                                {showPrivateKey && (
                                    <div className="space-y-2">
                                        <label className="text-sm font-medium">Your Private Key</label>
                                        <div className="bg-muted p-3 rounded-md break-all font-mono text-xs border border-border">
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

                                <div className="pt-2">
                                    <Button
                                        variant="default"
                                        className="w-full"
                                        onClick={() => {
                                            setIsExportKeyOpen(false);
                                            setShowPrivateKey(false);
                                        }}
                                    >
                                        Done
                                    </Button>
                                </div>
                            </div>
                        </DialogContent>
                    </Dialog>

                    {/* Register Dialog - shown when no auth */}
                    <RegisterDialog 
                        open={showRegisterDialog} 
                        onSuccess={() => {
                            refreshAuth();
                        }} 
                    />
                </div>
            </main>
            <ThemeCustomizer>
                {/* Hidden trigger since we moved it to header */}
                <span className="hidden" />
            </ThemeCustomizer>
        </div>
    );
}
