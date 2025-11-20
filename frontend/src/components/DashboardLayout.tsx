import { ThemeCustomizer } from "@/components/theme-customizer";
import { useCryptoAuth } from "@/context/CryptoAuthContext";
import { Settings } from "lucide-react";
import { Outlet } from "react-router-dom";
import { Button } from "./ui/button";

export default function DashboardLayout() {
    const { isLoading } = useCryptoAuth();

    if (isLoading) {
        return <div className="flex h-screen items-center justify-center bg-background text-foreground">Loading...</div>;
    }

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
                    <h1 className="text-foreground text-lg font-semibold">NiteChat</h1>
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
            </main>
        </div>
    );
}
