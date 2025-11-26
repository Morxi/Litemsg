import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserAvatar } from "@/components/UserAvatar";
import { Upload, ImageIcon, Link2, Loader2, Trash2, AlertCircle, User } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { uploadFile, updateNickname } from "@/lib/api";
import { cn } from "@/lib/utils";

interface AvatarSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentAvatar: string | null;
  nickname?: string | null;
  updateAvatar: (avatarUrl: string | null) => Promise<void>;
  onNicknameUpdate?: (newNickname: string) => void;
}

type StatusState = { type: "success" | "error"; message: string } | null;

export default function AvatarSettingsDialog({
  open,
  onOpenChange,
  currentAvatar,
  nickname,
  updateAvatar,
  onNicknameUpdate,
}: AvatarSettingsDialogProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [nicknameInput, setNicknameInput] = useState(nickname || "");
  const [status, setStatus] = useState<StatusState>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      if (filePreview) {
        URL.revokeObjectURL(filePreview);
      }
      setSelectedFile(null);
      setFilePreview(null);
      setUrlInput("");
      setStatus(null);
      setIsSaving(false);
    } else {
      // Reset nickname input when dialog opens
      setNicknameInput(nickname || "");
    }
  }, [open, filePreview, nickname]);

  const previewSource = useMemo(() => {
    if (filePreview) return filePreview;
    if (urlInput.trim()) return urlInput.trim();
    return currentAvatar;
  }, [filePreview, urlInput, currentAvatar]);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setStatus({ type: "error", message: "Please select an image file." });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setStatus({ type: "error", message: "Image must be smaller than 5MB." });
      return;
    }

    if (filePreview) {
      URL.revokeObjectURL(filePreview);
    }

    setSelectedFile(file);
    setFilePreview(URL.createObjectURL(file));
    setStatus(null);
  };

  const handleUpload = async () => {
    if (!selectedFile) {
      setStatus({ type: "error", message: "Select an image to upload." });
      return;
    }

    setIsSaving(true);
    setStatus(null);
    try {
      const uploaded = await uploadFile(selectedFile);
      await updateAvatar(uploaded.url);
      setStatus({ type: "success", message: "Avatar updated successfully." });
      onOpenChange(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to upload avatar.";
      setStatus({ type: "error", message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveUrl = async () => {
    const value = urlInput.trim();
    if (!value) {
      setStatus({ type: "error", message: "Enter an image URL first." });
      return;
    }

    setIsSaving(true);
    setStatus(null);
    try {
      await updateAvatar(value);
      setStatus({ type: "success", message: "Avatar updated successfully." });
      onOpenChange(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to update avatar.";
      setStatus({ type: "error", message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async () => {
    setIsSaving(true);
    setStatus(null);
    try {
      await updateAvatar(null);
      setStatus({ type: "success", message: "Avatar removed." });
      onOpenChange(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to remove avatar.";
      setStatus({ type: "error", message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleNicknameUpdate = async () => {
    if (nicknameInput.trim().length < 2) {
      setStatus({ type: "error", message: "Nickname must be at least 2 characters long." });
      return;
    }

    setIsSaving(true);
    setStatus(null);
    try {
      const updatedUser = await updateNickname(nicknameInput.trim());
      setStatus({ type: "success", message: "Nickname updated successfully." });
      onNicknameUpdate?.(updatedUser.nickname);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to update nickname.";
      setStatus({ type: "error", message });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Profile Settings</DialogTitle>
          <DialogDescription>
            Update your nickname and avatar. Changes are applied immediately.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Nickname Section */}
          <div className="space-y-3">
            <Label htmlFor="nickname" className="flex items-center gap-2">
              <User className="h-4 w-4" />
              Nickname
            </Label>
            <div className="flex gap-2">
              <Input
                id="nickname"
                placeholder="Enter your nickname"
                value={nicknameInput}
                onChange={(e) => setNicknameInput(e.target.value)}
                maxLength={32}
                className="flex-1"
              />
              <Button
                type="button"
                onClick={handleNicknameUpdate}
                disabled={isSaving || nicknameInput.trim() === nickname}
                variant="outline"
              >
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Update"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {nicknameInput.length}/32 characters
            </p>
          </div>

          {/* Avatar Section */}
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <UserAvatar
                name={nicknameInput || "User"}
                src={previewSource}
                size="lg"
                className="border border-border p-0.5"
              />
              <div className="text-sm text-muted-foreground">
                <p>Formats: PNG, JPG, GIF, WebP.</p>
                <p>Maximum size: 5 MB.</p>
              </div>
            </div>
            </div>

          <div className="space-y-2">
            <Label htmlFor="avatarFile" className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4" />
              Upload from device
            </Label>
            <Input
              id="avatarFile"
              type="file"
              accept="image/*"
              onChange={handleFileChange}
            />
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={handleUpload}
              disabled={isSaving || !selectedFile}
            >
              {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
              Upload & Save
            </Button>
          </div>

          <div className="space-y-2">
            <Label htmlFor="avatarUrl" className="flex items-center gap-2">
              <Link2 className="h-4 w-4" />
              Use image URL
            </Label>
            <Input
              id="avatarUrl"
              placeholder="https://example.com/avatar.png"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={handleSaveUrl}
              disabled={isSaving}
            >
              Save URL
            </Button>
          </div>

          <div className="space-y-2">
            <Label>Reset</Label>
            <Button
              type="button"
              variant="ghost"
              className="w-full text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20"
              onClick={handleRemove}
              disabled={isSaving}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Remove Avatar
            </Button>
          </div>

          {status && (
            <div
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-2 text-sm",
                status.type === "success"
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"
                  : "bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-300"
              )}
            >
              <AlertCircle className="h-4 w-4" />
              <span>{status.message}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
