import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/context/AuthContext";
import { pb } from "@/lib/pocketbase";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useLocation, useNavigate } from "react-router-dom";
import * as z from "zod";

const loginSchema = z.object({
    email: z.string().email("Invalid email address"),
    password: z.string().min(1, "Password is required"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

interface LoginProps {
    isDialog?: boolean;
    onSuccess?: () => void;
}

interface LocationState {
    from?: {
        pathname?: string;
    };
}

export default function Login({ isDialog = false, onSuccess }: LoginProps) {
    const { user } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    // Redirect if already logged in (only for full page)
    if (!isDialog && user) {
        const previousLocation = location.state as LocationState | null;
        const from = previousLocation?.from?.pathname || "/";
        navigate(from, { replace: true });
    }

    const {
        register,
        handleSubmit,
        formState: { errors },
    } = useForm<LoginFormValues>({
        resolver: zodResolver(loginSchema),
        defaultValues: {
            email: "local@local.local",
            password: "locallocal",
        }
    });

    const onSubmit = async (data: LoginFormValues) => {
        setIsLoading(true);
        setError(null);
        try {
            await pb.collection("users").authWithPassword(data.email, data.password);
            if (onSuccess) {
                onSuccess();
            } else if (!isDialog) {
                navigate("/");
            }
        } catch (err: unknown) {
            console.error(err);
            setError("Invalid email or password.");
        } finally {
            setIsLoading(false);
        }
    };

    const formContent = (
        <form onSubmit={handleSubmit(onSubmit)}>
            <div className="space-y-4 py-4">
                {error && (
                    <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                        {error}
                    </div>
                )}
                <div className="space-y-2">
                    <Label htmlFor="email">Email</Label>
                    <Input
                        id="email"
                        type="email"
                        placeholder="local@local.local"
                        {...register("email")}
                    />
                    {errors.email && (
                        <p className="text-xs text-red-500">{errors.email.message}</p>
                    )}
                </div>
                <div className="space-y-2">
                    <Label htmlFor="password">Password</Label>
                    <Input
                        id="password"
                        type="password"
                        {...register("password")}
                    />
                    {errors.password && (
                        <p className="text-xs text-red-500">{errors.password.message}</p>
                    )}
                </div>
                <Button type="submit" className="w-full mt-4" disabled={isLoading}>
                    {isLoading ? "Signing in..." : "Sign In"}
                </Button>
            </div>
        </form>
    );

    if (isDialog) {
        return (
            <>
                <DialogHeader>
                    <DialogTitle>Login to NiteChat</DialogTitle>
                    <DialogDescription>
                        Enter your credentials to unlock configuration settings.
                    </DialogDescription>
                </DialogHeader>
                {formContent}
            </>
        );
    }

    return (
        <div className="flex min-h-screen items-center justify-center bg-background p-4">
            <Card className="w-full max-w-md">
                <CardHeader>
                    <CardTitle>Login to NiteChat</CardTitle>
                    <CardDescription>Enter your credentials to access the control panel.</CardDescription>
                </CardHeader>
                <CardContent>
                    {formContent}
                </CardContent>
                <CardFooter>

                </CardFooter>
            </Card>
        </div>
    );
}
