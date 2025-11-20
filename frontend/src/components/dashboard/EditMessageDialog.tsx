import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

interface EditMessageDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    editMessageContent: string;
    setEditMessageContent: (value: string) => void;
    onEditMessage: () => void;
}

export default function EditMessageDialog({
    open,
    onOpenChange,
    editMessageContent,
    setEditMessageContent,
    onEditMessage
}: EditMessageDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="bg-card text-card-foreground border-border">
                <DialogHeader>
                    <DialogTitle>Edit Message</DialogTitle>
                    <DialogDescription>
                        Edit your message content. Click save when you're done.
                    </DialogDescription>
                </DialogHeader>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        onEditMessage();
                    }}
                >
                    <div className="grid gap-4">
                        <div className="grid gap-3">
                            <Label htmlFor="editMessageContent">Message Content</Label>
                            <Input
                                id="editMessageContent"
                                name="editMessageContent"
                                value={editMessageContent}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditMessageContent(e.target.value)}
                                placeholder="Enter message content"
                                className="bg-background border-input text-foreground"
                            />
                        </div>
                    </div>
                    <DialogFooter className="mt-6">
                        <DialogClose asChild>
                            <Button type="button" variant="outline">
                                Cancel
                            </Button>
                        </DialogClose>
                        <Button type="submit" disabled={!editMessageContent.trim()}>
                            Save Changes
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}