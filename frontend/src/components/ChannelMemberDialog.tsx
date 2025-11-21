import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCryptoAuth } from "@/hooks/use-crypto-auth";
import { type Channel } from "@/hooks/useNatsClient";
import { Check, Copy, Loader2, Trash2, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { UserAvatar } from "@/components/UserAvatar";

interface ChannelMemberDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    channel: Channel | null;
}

interface Member {
    id: string;
    role: "owner" | "admin" | "member";
    created: string;
    expand?: {
        user?: {
            id: string;
            nickname: string;
            avatar?: string;
        };
    };
}

export function ChannelMemberDialog({ open, onOpenChange, channel }: ChannelMemberDialogProps) {
    const { isAdmin, nickname } = useCryptoAuth();
    const [members, setMembers] = useState<Member[]>([]);
    const [loading, setLoading] = useState(false);
    const [inviteLoading, setInviteLoading] = useState(false);
    const [inviteLink, setInviteLink] = useState("");
    const [inviteCopied, setInviteCopied] = useState(false);
    const [maxUses, setMaxUses] = useState("1");
    const [expiresIn, setExpiresIn] = useState("24h");

    const fetchMembers = useCallback(async () => {
        if (!channel) return;
        setLoading(true);
        try {
            const response = await fetch(`/api/channels/${channel.id}/members`);
            if (response.ok) {
                const data = await response.json();
                setMembers(data);
            }
        } catch (error) {
            console.error("Failed to fetch members:", error);
        } finally {
            setLoading(false);
        }
    }, [channel]);

    useEffect(() => {
        if (open && channel) {
            fetchMembers();
            setInviteLink(""); // Reset invite link on open
        }
    }, [open, channel, fetchMembers]);

    const handleRemoveMember = async (memberId: string) => {
        if (!channel) return;
        if (!confirm("Are you sure you want to remove this member?")) return;

        try {
            const response = await fetch(`/api/channels/${channel.id}/members/${memberId}`, {
                method: "DELETE",
            });
            if (response.ok) {
                setMembers(members.filter((m) => m.id !== memberId));
            }
        } catch (error) {
            console.error("Failed to remove member:", error);
        }
    };

    const generateInvite = async () => {
        if (!channel) return;
        setInviteLoading(true);
        try {
            const response = await fetch(`/api/channels/${channel.id}/invites`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    max_uses: parseInt(maxUses) || 1,
                    expires_in: expiresIn,
                }),
            });

            if (response.ok) {
                const data = await response.json();
                // Construct full invite URL
                const url = `${window.location.origin}/invite/${data.code}`;
                setInviteLink(url);
            }
        } catch (error) {
            console.error("Failed to generate invite:", error);
        } finally {
            setInviteLoading(false);
        }
    };

    const copyInvite = () => {
        navigator.clipboard.writeText(inviteLink);
        setInviteCopied(true);
        setTimeout(() => setInviteCopied(false), 2000);
    };

    const canManageMembers = isAdmin || members.some(m => m.role === 'owner' && m.expand?.user?.nickname === nickname);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                    <DialogTitle>Manage Channel: #{channel?.name}</DialogTitle>
                    <DialogDescription>
                        Manage members and create invitation links.
                    </DialogDescription>
                </DialogHeader>

                <Tabs defaultValue="members" className="w-full">
                    <TabsList className="grid w-full grid-cols-2">
                        <TabsTrigger value="members">
                            <Users className="h-4 w-4 mr-2" />
                            Members
                        </TabsTrigger>
                        <TabsTrigger value="invites">
                            <UserPlus className="h-4 w-4 mr-2" />
                            Invite
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="members" className="space-y-4 mt-4">
                        <div className="rounded-md border">
                            <div className="max-h-[300px] overflow-y-auto">
                                {loading ? (
                                    <div className="flex justify-center p-4">
                                        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                                    </div>
                                ) : members.length === 0 ? (
                                    <div className="p-4 text-center text-sm text-muted-foreground">
                                        No members found.
                                    </div>
                                ) : (
                                    <div className="divide-y">
                                        {members.map((member) => (
                                            <div
                                                key={member.id}
                                                className="flex items-center justify-between p-3"
                                            >
                                                <div className="flex items-center gap-3">
                                                    <UserAvatar
                                                        name={member.expand?.user?.nickname || "Unknown User"}
                                                        src={member.expand?.user?.avatar ?? null}
                                                        size="sm"
                                                    />
                                                    <div>
                                                        <p className="text-sm font-medium">
                                                            {member.expand?.user?.nickname || "Unknown User"}
                                                        </p>
                                                        <p className="text-xs text-muted-foreground capitalize">
                                                            {member.role}
                                                        </p>
                                                    </div>
                                                </div>
                                                {canManageMembers && member.role !== "owner" && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-destructive hover:text-destructive/90"
                                                        onClick={() => handleRemoveMember(member.id)}
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </TabsContent>

                    <TabsContent value="invites" className="space-y-4 mt-4">
                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label>Max Uses</Label>
                                    <Input
                                        type="number"
                                        min="1"
                                        value={maxUses}
                                        onChange={(e) => setMaxUses(e.target.value)}
                                        placeholder="1"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label>Expires In</Label>
                                    <select
                                        className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                                        value={expiresIn}
                                        onChange={(e) => setExpiresIn(e.target.value)}
                                    >
                                        <option value="1h">1 Hour</option>
                                        <option value="24h">24 Hours</option>
                                        <option value="7d">7 Days</option>
                                        <option value="30d">30 Days</option>
                                        <option value="0">Never</option>
                                    </select>
                                </div>
                            </div>

                            <Button
                                className="w-full"
                                onClick={generateInvite}
                                disabled={inviteLoading}
                            >
                                {inviteLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Generate Invite Link
                            </Button>

                            {inviteLink && (
                                <div className="rounded-md bg-muted p-4">
                                    <Label className="text-xs text-muted-foreground">
                                        Share this link with others
                                    </Label>
                                    <div className="mt-2 flex items-center gap-2">
                                        <code className="flex-1 rounded border bg-background px-2 py-1 text-sm">
                                            {inviteLink}
                                        </code>
                                        <Button
                                            size="icon"
                                            variant="outline"
                                            className="h-8 w-8"
                                            onClick={copyInvite}
                                        >
                                            {inviteCopied ? (
                                                <Check className="h-4 w-4 text-green-500" />
                                            ) : (
                                                <Copy className="h-4 w-4" />
                                            )}
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </TabsContent>
                </Tabs>
            </DialogContent>
        </Dialog>
    );
}

