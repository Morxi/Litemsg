import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Send, Upload } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";
import type { ChangeEvent, FormEvent, RefObject } from "react";

interface MessageInputProps {
    fileInputRef: RefObject<HTMLInputElement | null>;
    onFileSelect: (e: ChangeEvent<HTMLInputElement>) => void;
    onSendMessage: (e: FormEvent) => void;
    messageInput: string;
    onMessageInputChange: (value: string) => void;
    placeholder: string;
    isAuthenticated: boolean;
    selectedChannelInfo?: Channel | null;
    connected: boolean;     // NATS连接状态（用于显示实时消息连接状态）
    canSend: boolean;       // 是否可以发送消息（API连接或NATS连接）
    nickname?: string | null;
    selectedChannel?: string | null;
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
    canSend,
    nickname,
    selectedChannel
}: MessageInputProps) {
    const canUpload = isAuthenticated || selectedChannelInfo?.allow_guest_uploads;
    const isSendDisabled = !canSend || !nickname || !selectedChannel || !messageInput.trim();
    const isUploadDisabled = !canSend || !nickname || !selectedChannel;

    // connected is used for displaying connection status to user
    // (could be used in future to show connection indicator)
    console.debug('[MessageInput] NATS connection status:', connected ? 'connected' : 'disconnected');

    return (
        <div className="p-4 border-t border-border">
            <form onSubmit={onSendMessage} className="flex gap-2">
                {/* File upload */}
                {canUpload && (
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
                    disabled={!canSend || !nickname || !selectedChannel}
                />
                <Button type="submit" disabled={isSendDisabled}>
                    <Send className="h-4 w-4" />
                </Button>
            </form>
        </div>
    );
}
