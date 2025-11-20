import { Crown, Shield, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface UserBadgeProps {
    isAdmin?: boolean;
    isVerified?: boolean;
    verifiedVariant?: "shield" | "check";
    size?: "sm" | "default"; // sm = h-3 w-3, default = h-3.5 w-3.5
    className?: string;
}

export function UserBadge({ 
    isAdmin, 
    isVerified, 
    verifiedVariant = "shield",
    size = "sm",
    className 
}: UserBadgeProps) {
    const iconSize = size === "default" ? "h-3.5 w-3.5" : "h-3 w-3";

    if (isAdmin) {
        return (
            <span title="Administrator" className={cn("text-yellow-500 inline-flex items-center", className)}>
                <Crown className={cn(iconSize, "fill-yellow-500")} />
            </span>
        );
    }

    if (isVerified) {
        const Icon = verifiedVariant === "check" ? CheckCircle2 : Shield;
        const title = verifiedVariant === "check" ? "Verified Account" : "Verified User";
        
        return (
            <span title={title} className={cn("text-green-500 inline-flex items-center", className)}>
                <Icon className={iconSize} />
            </span>
        );
    }

    return null;
}

