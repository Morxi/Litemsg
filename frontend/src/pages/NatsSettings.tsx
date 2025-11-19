import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import * as z from "zod";

const natsSchema = z.object({
    name: z.string().min(1, "Name is required"),
    host: z.string().min(1, "Host is required"),
    port: z.number().min(1, "Port must be valid"),
    useAuth: z.boolean(),
    username: z.string().optional(),
    password: z.string().optional(),
    token: z.string().optional(),
});

type NatsFormValues = z.infer<typeof natsSchema>;

export default function NatsSettings() {
    const [isLoading, setIsLoading] = useState(false);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const {
        register,
        handleSubmit,
        watch,
        setValue,
        formState: { errors },
    } = useForm<NatsFormValues>({
        resolver: zodResolver(natsSchema),
        defaultValues: {
            name: "Local NATS",
            host: "0.0.0.0",
            port: 4222,
            useAuth: false,
            username: "",
            password: "",
            token: "",
        },
    });

    const useAuth = watch("useAuth");

    useEffect(() => {
        // Load saved settings from localStorage for demo purposes
        const saved = localStorage.getItem("nats_config");
        if (saved) {
            const parsed = JSON.parse(saved);
            Object.keys(parsed).forEach((key) => {
                setValue(key as keyof NatsFormValues, parsed[key]);
            });
        }
    }, [setValue]);

    const onSubmit = async (data: NatsFormValues) => {
        setIsLoading(true);
        setSuccessMessage(null);

        // Simulate API call / Save to Storage
        try {
            console.log("Saving NATS config:", data);
            localStorage.setItem("nats_config", JSON.stringify(data));

            // Simulate network delay
            await new Promise(resolve => setTimeout(resolve, 800));

            setSuccessMessage("Configuration saved successfully!");
            setTimeout(() => setSuccessMessage(null), 3000);
        } catch (error) {
            console.error("Failed to save config", error);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="h-full flex">
            {/* Channel-like sidebar for settings */}
            <div className="w-60 bg-sidebar border-r border-sidebar-border p-4">
                <h3 className="text-sidebar-foreground font-semibold mb-4">Configuration</h3>
                <div className="space-y-2">
                    <div className="text-primary font-medium">Server Settings</div>
                    <div className="text-muted-foreground text-sm">Authentication</div>
                    <div className="text-muted-foreground text-sm">Connections</div>
                </div>
            </div>

            {/* Main content */}
            <div className="flex-1 bg-background p-6 overflow-y-auto">
                <div className="max-w-4xl mx-auto">
                    <div className="mb-6">
                        <h2 className="text-3xl font-bold tracking-tight text-foreground">NATS Settings</h2>
                        <p className="text-muted-foreground">
                            Configure your NATS messaging server instances.
                        </p>
                    </div>

                    <Card className="bg-card border-border">
                        <CardHeader>
                            <CardTitle className="text-card-foreground">Instance Configuration</CardTitle>
                            <CardDescription className="text-muted-foreground">
                                Update the connection details for your NATS server.
                            </CardDescription>
                        </CardHeader>
                        <form onSubmit={handleSubmit(onSubmit)}>
                            <CardContent className="space-y-4">
                                {successMessage && (
                                    <div className="rounded-md bg-green-900/50 p-3 text-sm text-green-400 border border-green-700">
                                        {successMessage}
                                    </div>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="name">Instance Name</Label>
                                        <Input id="name" placeholder="Production Cluster" {...register("name")} />
                                        {errors.name && <p className="text-xs text-red-500">{errors.name.message}</p>}
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="host">Host</Label>
                                        <Input id="host" placeholder="nats.example.com" {...register("host")} />
                                        {errors.host && <p className="text-xs text-red-500">{errors.host.message}</p>}
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="port">Port</Label>
                                        <Input id="port" type="number" placeholder="4222" {...register("port")} />
                                        {errors.port && <p className="text-xs text-red-500">{errors.port.message}</p>}
                                    </div>
                                </div>

                                <div className="flex items-center space-x-2 pt-2">
                                    <Switch
                                        id="use-auth"
                                        checked={useAuth}
                                        onCheckedChange={(checked) => setValue("useAuth", checked)}
                                    />
                                    <Label htmlFor="use-auth" className="text-white">Enable Authentication</Label>
                                </div>

                                {useAuth && (
                                    <div className="rounded-md border border-border p-4 bg-muted/50 space-y-4 animate-in fade-in slide-in-from-top-2">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="space-y-2">
                                                <Label htmlFor="username">Username</Label>
                                                <Input id="username" placeholder="admin" {...register("username")} />
                                            </div>
                                            <div className="space-y-2">
                                                <Label htmlFor="password">Password</Label>
                                                <Input id="password" type="password" {...register("password")} />
                                            </div>
                                        </div>
                                        <div className="relative">
                                            <div className="absolute inset-0 flex items-center">
                                                <span className="w-full border-t border-border" />
                                            </div>
                                            <div className="relative flex justify-center text-xs uppercase">
                                                <span className="bg-background px-2 text-muted-foreground">Or using Token</span>
                                            </div>
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="token">Auth Token</Label>
                                            <Input id="token" type="password" placeholder="s3cr3t-t0k3n" {...register("token")} />
                                        </div>
                                    </div>
                                )}

                            </CardContent>
                            <CardFooter className="flex justify-between">
                                <Button variant="outline" type="button" onClick={() => window.history.back()}>Cancel</Button>
                                <Button type="submit" disabled={isLoading}>
                                    {isLoading ? "Saving..." : "Save Changes"}
                                </Button>
                            </CardFooter>
                        </form>
                    </Card>
                </div>
            </div>
        </div>
    );
}

