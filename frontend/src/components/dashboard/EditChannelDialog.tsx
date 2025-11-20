import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import type { Channel } from "@/hooks/useNatsClient";

interface EditChannelDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    editChannelId: string | null;
    editChannelDescription: string;
    setEditChannelDescription: (value: string) => void;
    editPersistMessages: boolean;
    setEditPersistMessages: (value: boolean) => void;
    errorMessage: string;
    channels: Channel[];
    onUpdateChannel: () => void;
}

export default function EditChannelDialog({
    open,
    onOpenChange,
    editChannelId,
    editChannelDescription,
    setEditChannelDescription,
    editPersistMessages,
    setEditPersistMessages,
    errorMessage,
    channels,
    onUpdateChannel
}: EditChannelDialogProps) {
    if (!editChannelId) return null;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="bg-card text-card-foreground border-border">
                <DialogHeader>
                    <DialogTitle>Edit Channel Settings</DialogTitle>
                    <DialogDescription>
                        Make changes to your channel here. Click save when you're done.
                    </DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        onUpdateChannel();
                    }}
                >
                    {errorMessage && (
                        <div className="bg-destructive/10 border border-destructive/50 text-destructive px-4 py-3 rounded mb-4">
                            {errorMessage}
                        </div>
                    )}
                    <div className="grid gap-4">
                        <div className="grid gap-3">
                            <Label htmlFor="editChannelName">Channel Name</Label>
                            <div id="editChannelName" className="text-sm text-muted-foreground">
                                #{channels.find(c => c.id === editChannelId)?.name}
                            </div>
                        </div>
                        <div className="grid gap-3">
                            <Label htmlFor="editChannelDescription">Description</Label>
                            <Input
                                id="editChannelDescription"
                                name="editChannelDescription"
                                value={editChannelDescription}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditChannelDescription(e.target.value)}
                                placeholder="What's this channel about?"
                                className="bg-background border-input text-foreground"
                            />
                        </div>
                        <div className="flex items-center justify-between space-x-2">
                            <div className="flex-1">
                                <Label htmlFor="editPersistMessages" className="text-sm font-medium">
                                    Persist Messages to Database
                                </Label>
                                <p className="text-xs text-muted-foreground mt-1">
                                    {editPersistMessages
                                        ? "Messages will be saved permanently"
                                        : "Messages only in JetStream (temporary)"}
                                </p>
                            </div>
                            <Switch
                                id="editPersistMessages"
                                checked={editPersistMessages}
                                onCheckedChange={setEditPersistMessages}
                            />
                        </div>
                    </div>
                    <DialogFooter className="mt-6">
                        <DialogClose asChild>
                            <Button variant="outline" type="button">Cancel</Button>
                        </DialogClose>
                        <Button type="submit">Save changes</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}