import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { Channel } from "@/hooks/useNatsClient";

interface DeleteChannelDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    channelToDelete: Channel | null;
    onDeleteChannel: () => void;
    onCancel: () => void;
}

export default function DeleteChannelDialog({
    open,
    onOpenChange,
    channelToDelete,
    onDeleteChannel,
    onCancel
}: DeleteChannelDialogProps) {
    const isDMChannel = channelToDelete?.type === 'dm';
    const actionText = isDMChannel ? 'Leave Chat' : 'Delete Channel';
    const channelDisplayName = isDMChannel ? channelToDelete?.name : `#${channelToDelete?.name}`;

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
                        {isDMChannel ? (
                            <>This will remove you from this direct message chat. The other person will still be able to access the conversation.</>
                        ) : (
                            <>This will deactivate the channel. All existing messages will be preserved, but users won't be able to access this channel anymore.</>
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
                            onClick={onDeleteChannel}
                            variant="destructive"
                        >
                            {actionText}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}