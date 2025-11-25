import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Send, Upload } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";
import type { ChangeEvent, FormEvent, RefObject } from "react";
import type { Conversation } from "@/lib/api";

interface MessageInputProps {
    fileInputRef: RefObject<HTMLInputElement | null>;
    onFileSelect: (e: ChangeEvent<HTMLInputElement>) => void;
    onSendMessage: (e: FormEvent) => void;
    messageInput: string;
    onMessageInputChange: (value: string) => void;
    placeholder: string;
    isAuthenticated: boolean;
    selectedChannelInfo?: Channel | Conversation | null;
    connected: boolean;
    nickname?: string | null;
    selectedChannel?: string | null;
    canUpload?: boolean;
    channelType?: string;
}

export default function MessageInput({
    fileInputRef,
    onFileSelect,
    onSendMessage,
    messageInput,
    onMessageInputChange,
    placeholder,
    isAuthenticated,
    selectedChannelInfo,
    connected,
    nickname,
    selectedChannel,
    canUpload,
    channelType
}: MessageInputProps) {
    const effectiveCanUpload = canUpload ?? (
        isAuthenticated ||
        (selectedChannelInfo && 'allow_guest_uploads' in selectedChannelInfo && selectedChannelInfo.allow_guest_uploads) ||
        channelType === 'dm'
    );

    const isSendDisabled = !connected || !nickname || !selectedChannel || !messageInput.trim();
    const isUploadDisabled = !connected || !nickname || !selectedChannel || !effectiveCanUpload;

    return (
        <div className="p-4 border-t border-border">
            <form onSubmit={onSendMessage} className="flex gap-2">
                {/* File upload */}
                {effectiveCanUpload && (
                    <>
                        <input
                            ref={fileInputRef}
                            type="file"
                            multiple
                            onChange={onFileSelect}
                            className="hidden"
                        />
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploadDisabled}
                            title="Upload files"
                        >
                            <Upload className="h-4 w-4" />
                        </Button>
                    </>
                )}
                <Input
                    type="text"
                    value={messageInput}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => onMessageInputChange(e.target.value)}
                    placeholder={placeholder}
                    className="flex-1 bg-background border-input text-foreground placeholder:text-muted-foreground"
                    disabled={!connected || !nickname || !selectedChannel}
                />
                <Button type="submit" disabled={isSendDisabled}>
                    <Send className="h-4 w-4" />
                </Button>
            </form>
        </div>
    );
}
