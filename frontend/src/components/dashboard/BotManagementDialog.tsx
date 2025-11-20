import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Plus, Bot, Trash2, Copy, RefreshCw } from "lucide-react";
import type { Channel } from "@/hooks/useNatsClient";

interface BotConfig {
    id: string;
    name: string;
    description: string;
    token: string;
    enabled: boolean;
    created: string;
}

interface BotManagementDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    botManageChannel: Channel | null;
    bots: BotConfig[];
    createBotDialogOpen: boolean;
    onCreateBotDialogOpen: (open: boolean) => void;
    newBotName: string;
    setNewBotName: (value: string) => void;
    newBotDescription: string;
    setNewBotDescription: (value: string) => void;
    botError: string;
    setBotError: (value: string) => void;
    onCreateBot: () => void;
    onDeleteBot: (botId: string) => void;
    onToggleBot: (botId: string, enabled: boolean) => void;
    onRegenerateToken: (botId: string) => void;
    onCopyToClipboard: (text: string) => void;
}

export default function BotManagementDialog({
    open,
    onOpenChange,
    botManageChannel,
    bots,
    createBotDialogOpen,
    onCreateBotDialogOpen,
    newBotName,
    setNewBotName,
    newBotDescription,
    setNewBotDescription,
    botError,
    setBotError,
    onCreateBot,
    onDeleteBot,
    onToggleBot,
    onRegenerateToken,
    onCopyToClipboard
}: BotManagementDialogProps) {
    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="bg-card text-card-foreground border-border max-w-3xl">
                    <DialogHeader>
                        <DialogTitle>Bot Management - #{botManageChannel?.name}</DialogTitle>
                        <DialogDescription>
                            Create and manage bots for this channel. Bots can send messages via API using their authentication token.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4">
                        {/* Create New Bot Button */}
                        <Button
                            onClick={() => {
                                onCreateBotDialogOpen(true);
                                setNewBotName("");
                                setNewBotDescription("");
                                setBotError("");
                            }}
                            className="mb-2"
                        >
                            <Plus className="mr-2 h-4 w-4" />
                            Create New Bot
                        </Button>

                        {/* Bot List */}
                        <div className="space-y-2">
                            <h3 className="font-semibold text-sm">Existing Bots</h3>
                            {bots.length === 0 ? (
                                <p className="text-sm text-muted-foreground py-4 text-center">No bots created yet</p>
                            ) : (
                                <div className="space-y-2 max-h-96 overflow-y-auto">
                                    {bots.map((bot) => (
                                        <div key={bot.id} className="border border-border rounded-lg p-4 space-y-3">
                                            <div className="flex items-start justify-between">
                                                <div className="flex-1">
                                                    <div className="flex items-center gap-2">
                                                        <Bot className="h-4 w-4 text-muted-foreground" />
                                                        <h4 className="font-semibold">{bot.name}</h4>
                                                        <Switch
                                                            checked={bot.enabled}
                                                            onCheckedChange={(checked) => onToggleBot(bot.id, checked)}
                                                        />
                                                    </div>
                                                    {bot.description && (
                                                        <p className="text-sm text-muted-foreground mt-1">{bot.description}</p>
                                                    )}
                                                </div>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => onDeleteBot(bot.id)}
                                                    className="text-destructive hover:text-destructive"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>

                                            <div className="space-y-2">
                                                <Label className="text-xs text-muted-foreground">Authentication Token</Label>
                                                <div className="flex gap-2">
                                                    <Input
                                                        value={bot.token}
                                                        readOnly
                                                        className="bg-background border-input text-foreground font-mono text-xs"
                                                    />
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => onCopyToClipboard(bot.token)}
                                                        title="Copy token"
                                                    >
                                                        <Copy className="h-4 w-4" />
                                                    </Button>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => onRegenerateToken(bot.id)}
                                                        title="Regenerate token"
                                                    >
                                                        <RefreshCw className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                                <div className="bg-muted/50 rounded p-3 text-xs font-mono space-y-2">
                                                    <p className="text-muted-foreground">Example API Request:</p>
                                                    <code className="block text-foreground">
                                                        curl -X POST http://localhost:8090/api/bot/message \u003cbr />
                                                        &nbsp;&nbsp;-H "Authorization: Bearer {bot.token}" \u003cbr />
                                                        &nbsp;&nbsp;-H "Content-Type: application/json" \u003cbr />
                                                        &nbsp;&nbsp;-d '{'"'"'{'"'"'content"'"'"': "'"'"'Hello from bot!'"'"'}'"'"'}'
                                                    </code>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Create New Bot Dialog */}
            <Dialog open={createBotDialogOpen} onOpenChange={onCreateBotDialogOpen}>
                <DialogContent className="bg-card text-card-foreground border-border">
                    <DialogHeader>
                        <DialogTitle>Create New Bot</DialogTitle>
                        <DialogDescription>
                            Enter bot details to create a new bot for this channel.
                        </DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={e => {
                            e.preventDefault();
                            onCreateBot();
                        }}
                    >
                        {botError && (
                            <div className="bg-destructive/10 border border-destructive/50 text-destructive px-4 py-2 rounded text-sm mb-4">
                                {botError}
                            </div>
                        )}
                        <div className="grid gap-4">
                            <div className="grid gap-3">
                                <Label htmlFor="botName">Bot Name</Label>
                                <Input
                                    id="botName"
                                    name="botName"
                                    value={newBotName}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                        setNewBotName(e.target.value);
                                        setBotError("");
                                    }}
                                    placeholder="e.g., GitHub Notifier"
                                    className="bg-background border-input text-foreground"
                                />
                            </div>
                            <div className="grid gap-3">
                                <Label htmlFor="botDescription">Description (optional)</Label>
                                <Input
                                    id="botDescription"
                                    name="botDescription"
                                    value={newBotDescription}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewBotDescription(e.target.value)}
                                    placeholder="What does this bot do?"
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
                            <Button type="submit">
                                <Plus className="mr-2 h-4 w-4" />
                                Create Bot
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}