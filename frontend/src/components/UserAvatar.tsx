import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { getAvatarColor } from "@/components/dashboard/utils";

type AvatarSize = "sm" | "md" | "lg";

const sizeMap: Record<AvatarSize, { box: string; image: string; font: string }> = {
  sm: { box: "w-8 h-8", image: "w-8 h-8", font: "text-xs" },
  md: { box: "w-10 h-10", image: "w-10 h-10", font: "text-sm" },
  lg: { box: "w-12 h-12", image: "w-12 h-12", font: "text-base" },
};

interface UserAvatarProps {
  name: string;
  src?: string | null;
  size?: AvatarSize;
  className?: string;
  children?: ReactNode;
}

export function UserAvatar({
  name,
  src,
  size = "md",
  className,
  children,
}: UserAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const initials = name?.trim()?.charAt(0)?.toUpperCase() || "?";
  const styles = sizeMap[size];
  const showImage = Boolean(src && failedSrc !== src);

  return (
    <div className={cn("relative flex-shrink-0", className)}>
      {showImage ? (
        <img
          src={src as string | undefined}
          alt={`${name}'s avatar`}
          className={cn("rounded-full object-cover", styles.image)}
          onError={() => setFailedSrc(src ?? null)}
        />
      ) : (
        <div
          className={cn(
            "rounded-full flex items-center justify-center text-white font-semibold",
            styles.box,
            styles.font,
            getAvatarColor(name || "Guest")
          )}
        >
          {initials}
        </div>
      )}
      {children}
    </div>
  );
}
