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
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="bg-card text-card-foreground border-border">
                <DialogHeader>
                    <DialogTitle>Delete Channel</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                    <p className="text-muted-foreground">
                        Are you sure you want to delete the channel <span className="font-semibold text-foreground">#{channelToDelete?.name}</span>?
                    </p>
                    <p className="text-sm text-muted-foreground">
                        This will deactivate the channel. All existing messages will be preserved, but users won't be able to access this channel anymore.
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