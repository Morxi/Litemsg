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
    const actionText = 'Delete Channel';
    const channelDisplayName = `#${channelToDelete?.name}`;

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
                        <span className="text-destructive font-semibold">Warning:</span> This will permanently delete the channel for all users.
                        All existing messages will be preserved, but no one will be able to access this channel anymore.
                        This action cannot be undone.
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
                            Delete Channel
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}