import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

interface CreateChannelDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    newChannelName: string;
    setNewChannelName: (value: string) => void;
    newChannelDescription: string;
    setNewChannelDescription: (value: string) => void;
    persistMessages: boolean;
    setPersistMessages: (value: boolean) => void;
    maxAge: number;
    setMaxAge: (value: number) => void;
    maxMsgs: number;
    setMaxMsgs: (value: number) => void;
    errorMessage: string;
    setErrorMessage: (value: string) => void;
    onCreateChannel: () => void;
    isAdmin: boolean;
}

export default function CreateChannelDialog({
    open,
    onOpenChange,
    newChannelName,
    setNewChannelName,
    newChannelDescription,
    setNewChannelDescription,
    persistMessages,
    setPersistMessages,
    maxAge,
    setMaxAge,
    maxMsgs,
    setMaxMsgs,
    errorMessage,
    setErrorMessage,
    onCreateChannel,
    isAdmin
}: CreateChannelDialogProps) {
    if (!isAdmin) return null;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogTrigger asChild>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-muted-foreground hover:text-sidebar-foreground">
                    <Plus className="h-4 w-4" />
                </Button>
            </DialogTrigger>
            <DialogContent className="bg-card text-card-foreground border-border sm:max-w-[425px]">
                <form
                    onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
                        e.preventDefault();
                        onCreateChannel();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>Create New Channel</DialogTitle>
                        <DialogDescription>
                            Make changes to your channel here. Click create when you're done.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="grid gap-4">
                        {errorMessage && (
                            <div className="bg-destructive/10 border border-destructive/50 text-destructive px-4 py-3 rounded">
                                {errorMessage}
                            </div>
                        )}
                        <div className="grid gap-3">
                            <Label htmlFor="channelName">Channel Name</Label>
                            <Input
                                id="channelName"
                                name="channelName"
                                value={newChannelName}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                    setNewChannelName(e.target.value);
                                    setErrorMessage("");
                                }}
                                placeholder="e.g., dev-team"
                                className="bg-background border-input text-foreground"
                            />
                        </div>
                        <div className="grid gap-3">
                            <Label htmlFor="channelDescription">Description (optional)</Label>
                            <Input
                                id="channelDescription"
                                name="channelDescription"
                                value={newChannelDescription}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    setNewChannelDescription(e.target.value)
                                }
                                placeholder="What's this channel about?"
                                className="bg-background border-input text-foreground"
                            />
                        </div>
                        <div className="flex items-center justify-between space-x-2">
                            <div className="flex-1">
                                <Label htmlFor="persistMessages" className="text-sm font-medium">
                                    Persist Messages to Database
                                </Label>
                                <p className="text-xs text-muted-foreground mt-1">
                                    {persistMessages
                                        ? "Messages will be saved permanently"
                                        : "Messages only in JetStream (temporary)"}
                                </p>
                            </div>
                            <Switch
                                id="persistMessages"
                                checked={persistMessages}
                                onCheckedChange={setPersistMessages}
                            />
                        </div>

                        {/* Retention Settings for Non-Persistent Channels */}
                        {!persistMessages && (
                            <>
                                <div className="grid gap-3 pt-2 border-t border-border">
                                    <Label htmlFor="maxAge" className="text-sm font-medium">
                                        Message Retention Time (days)
                                    </Label>
                                    <Input
                                        id="maxAge"
                                        name="maxAge"
                                        type="number"
                                        min="1"
                                        max="365"
                                        value={maxAge}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                            setMaxAge(parseInt(e.target.value) || 7)
                                        }
                                        placeholder="7"
                                        className="bg-background border-input text-foreground"
                                    />
                                    <p className="text-xs text-muted-foreground -mt-2">
                                        Messages older than this will be automatically deleted
                                    </p>
                                </div>
                                <div className="grid gap-3">
                                    <Label htmlFor="maxMsgs" className="text-sm font-medium">
                                        Maximum Messages
                                    </Label>
                                    <Input
                                        id="maxMsgs"
                                        name="maxMsgs"
                                        type="number"
                                        min="10"
                                        max="1000000"
                                        value={maxMsgs}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                            setMaxMsgs(parseInt(e.target.value) || 1000)
                                        }
                                        placeholder="1000"
                                        className="bg-background border-input text-foreground"
                                    />
                                    <p className="text-xs text-muted-foreground -mt-2">
                                        Maximum number of messages to retain in the stream
                                    </p>
                                </div>
                            </>
                        )}
                    </div>
                    <DialogFooter className="mt-4">
                        <DialogClose asChild>
                            <Button type="button" variant="outline">
                                Cancel
                            </Button>
                        </DialogClose>
                        <Button type="submit">Create Channel</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}