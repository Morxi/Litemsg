import {
    Dialog,
    DialogContent,
    DialogTrigger,
} from "@/components/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import Login from "@/pages/Login";
import { LayoutDashboard, LogIn, LogOut, Server, Settings } from "lucide-react";
import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Button } from "./ui/button";
import { ThemeCustomizer } from "@/components/theme-customizer";

export default function DashboardLayout() {
    const { user, logout, isLoading } = useAuth();
    const location = useLocation();
    const [isLoginOpen, setIsLoginOpen] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);

    if (isLoading) {
        return <div className="flex h-screen items-center justify-center bg-background text-foreground">Loading...</div>;
    }

    const navItems = [
        { href: "/", label: "Overview", icon: LayoutDashboard, public: true },
        { href: "/nats", label: "NATS Settings", icon: Server, public: false },
    ];

    const handleNavClick = (e: React.MouseEvent, item: { href: string, public: boolean }) => {
        if (!item.public && !user) {
            e.preventDefault();
            setIsLoginOpen(true);
        }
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

                {/* Bottom Settings Button */}
                <div className="h-14 bg-sidebar border-t border-sidebar-border flex items-center justify-start px-4">
                    {user ? (
                        <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
                            <DialogTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground gap-2 w-full justify-start"
                                >
                                    <Settings className="h-4 w-4" />
                                    <div className="flex flex-col items-start">
                                        <span className="text-sm font-medium leading-none">{user.email.split('@')[0]}</span>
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
                                        <p className="text-sm font-medium">{user.email}</p>
                                        <p className="text-xs text-muted-foreground capitalize">
                                            {user.collectionId === '_superusers' ? 'Superuser' : 'User'}
                                        </p>
                                    </div>

                                    <nav className="space-y-2">
                                        <h4 className="text-sm font-semibold text-foreground">Navigation</h4>
                                        {navItems.map((item) => {
                                            const Icon = item.icon;
                                            const isActive = location.pathname === item.href;
                                            const isLocked = !item.public && !user;

                                            return (
                                                <Link
                                                    key={item.href}
                                                    to={item.href}
                                                    onClick={(e) => {
                                                        handleNavClick(e, item);
                                                        setIsSettingsOpen(false);
                                                    }}
                                                    className={cn(
                                                        "flex items-center gap-3 px-3 py-2 rounded-md transition-colors text-sm",
                                                        isActive
                                                            ? "bg-accent text-accent-foreground font-medium"
                                                            : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                                                        isLocked && "opacity-50 cursor-not-allowed hover:bg-transparent"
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
                    ) : (
                        <Dialog open={isLoginOpen} onOpenChange={setIsLoginOpen}>
                            <DialogTrigger asChild>
                                <Button variant="ghost" size="sm" className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground gap-2">
                                    <LogIn className="h-4 w-4" />
                                    <span className="text-sm">Login</span>
                                </Button>
                            </DialogTrigger>
                            <DialogContent className="bg-card text-card-foreground border-border">
                                <Login isDialog={true} onSuccess={() => setIsLoginOpen(false)} />
                            </DialogContent>
                        </Dialog>
                    )}
                </div>
            </main>
            <ThemeCustomizer>
                {/* Hidden trigger since we moved it to header */}
                <span className="hidden" />
            </ThemeCustomizer>
        </div>
    );
}
