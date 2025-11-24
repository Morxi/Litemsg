import { useState } from "react";
import RegisterDialog from "@/components/RegisterDialog";
import { UserRegistrationDialog } from "@/components/UserRegistrationDialog";
import { useCryptoAuth } from "@/hooks/use-crypto-auth";

interface AuthProviderProps {
    children: (authState: {
        isAuthenticated: boolean;
        isGuest: boolean;
        isLoading: boolean;
        userRegistrationRequired: any;
    }) => React.ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
    const {
        isAuthenticated,
        isGuest,
        isLoading,
        userRegistrationRequired
    } = useCryptoAuth();

    // Local state for registration dialog
    const [showRegisterDialog, setShowRegisterDialog] = useState(false);

    const authState = {
        isAuthenticated,
        isGuest,
        isLoading,
        userRegistrationRequired
    };

    return (
        <>
            {children(authState)}

            {/* Registration Dialog for new users */}
            <UserRegistrationDialog
                open={userRegistrationRequired.required}
                onOpenChange={(open) => {
                    if (!open) {
                        // Handle dialog close - possibly logout
                    }
                }}
            />

            {/* Register Dialog for explicit registration */}
            <RegisterDialog
                open={showRegisterDialog}
                onSuccess={() => setShowRegisterDialog(false)}
            />
        </>
    );
}