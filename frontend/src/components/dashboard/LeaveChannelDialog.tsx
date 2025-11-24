import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { Channel } from "@/hooks/useNatsClient";

interface LeaveChannelDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    channelToLeave: Channel | null;
    onLeaveChannel: () => void;
    onCancel: () => void;
}

export default function LeaveChannelDialog({
    open,
    onOpenChange,
    channelToLeave,
    onLeaveChannel,
    onCancel
}: LeaveChannelDialogProps) {
    const isDMChannel = channelToLeave?.type === 'private_message';
    const isConversation = channelToLeave?.type === 'conversation';

    // Determine the action text based on channel type
    const actionText = isDMChannel || isConversation ? 'Leave Chat' : 'Leave Channel';
    const channelDisplayName = isDMChannel || isConversation
        ? channelToLeave?.name
        : `#${channelToLeave?.name}`;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="bg-card text-card-foreground border-border">
                <DialogHeader>
                    <DialogTitle>{actionText}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                    <p className="text-muted-foreground">
                        Are you sure you want to {actionText.toLowerCase()} <span className="font-semibold text-foreground">{channelDisplayName}</span>?
                    </p>
                    <p className="text-sm text-muted-foreground">
                        {isDMChannel || isConversation ? (
                            <>This will remove you from this chat. You won't receive new messages from this conversation, but other participants will still be able to access the chat history.</>
                        ) : (
                            <>This will remove you from this channel. You won't receive new messages or be able to access this channel anymore, but other members will still be able to participate.</>
                        )}
                    </p>
                    <div className="flex gap-2 justify-end">
                        <Button
                            variant="outline"
                            onClick={onCancel}
                            className="border-border text-muted-foreground hover:bg-accent"
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={onLeaveChannel}
                            className="bg-orange-600 hover:bg-orange-700 text-white border-orange-600"
                        >
                            {actionText}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}