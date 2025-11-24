import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
// import { Checkbox } from '@/components/ui/checkbox';
import { AlertCircle, Key, User, Shield } from 'lucide-react';
import { useCryptoAuth } from '@/hooks/use-crypto-auth';

interface UserRegistrationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UserRegistrationDialog({ open, onOpenChange }: UserRegistrationDialogProps) {
  const { userRegistrationRequired, registerUserWithConfirmation, dismissUserRegistration, isLoading } = useCryptoAuth();
  const [nickname, setNickname] = useState(userRegistrationRequired.storedNickname || '');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!nickname.trim()) {
      setError('Nickname is required');
      return;
    }

    if (!consent) {
      setError('You must consent to create an account');
      return;
    }

    try {
      await registerUserWithConfirmation(nickname.trim(), consent);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    }
  };

  const handleDismiss = () => {
    dismissUserRegistration();
    onOpenChange(false);
  };

  const formatPublicKey = (key: string | null) => {
    if (!key) return '';
    return `${key.substring(0, 8)}...${key.substring(key.length - 8)}`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <User className="h-5 w-5" />
            Create Your Account
          </DialogTitle>
          <DialogDescription>
            Your cryptographic key was found, but no account exists on this server yet.
            Would you like to create an account?
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Key Information */}
          <div className="bg-muted/50 p-3 rounded-lg">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
              <Key className="h-4 w-4" />
              Your Public Key
            </div>
            <code className="text-xs bg-background px-2 py-1 rounded block break-all">
              {formatPublicKey(userRegistrationRequired.publicKey)}
            </code>
          </div>

          {/* Server Error */}
          {userRegistrationRequired.serverError && (
            <div className="flex items-start gap-2 p-3 bg-destructive/10 border border-destructive/20 rounded-lg">
              <AlertCircle className="h-4 w-4 text-destructive mt-0.5 flex-shrink-0" />
              <div className="text-sm">
                <p className="font-medium text-destructive">Server Response</p>
                <p className="text-destructive/80">{userRegistrationRequired.serverError}</p>
              </div>
            </div>
          )}

          {/* Nickname Input */}
          <div className="space-y-2">
            <Label htmlFor="nickname">Display Name</Label>
            <Input
              id="nickname"
              type="text"
              placeholder="Enter your display name"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={50}
              required
            />
            <p className="text-xs text-muted-foreground">
              This is how others will see you in chat
            </p>
          </div>

          {/* Consent Checkbox */}
          <div className="space-y-2">
            <div className="flex items-start space-x-2">
              <input
                type="checkbox"
                id="consent"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <Label htmlFor="consent" className="text-sm leading-tight">
                I understand that an account will be created on this server using my cryptographic key.
                This action is irreversible and will associate this key with the server permanently.
              </Label>
            </div>
          </div>

          {/* Privacy Notice */}
          <div className="flex items-start gap-2 p-3 bg-blue-50 border border-blue-200 rounded-lg">
            <Shield className="h-4 w-4 text-blue-600 mt-0.5 flex-shrink-0" />
            <div className="text-sm text-blue-800">
              <p className="font-medium">Privacy & Security</p>
              <p className="text-blue-700">
                Your cryptographic key remains private. Only your public key is stored on the server.
                You can always export your keys for backup or use on other servers.
              </p>
            </div>
          </div>

          {/* Error Display */}
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-2 rounded">
              {error}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleDismiss}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!consent || !nickname.trim() || isLoading}
            >
              {isLoading ? 'Creating...' : 'Create Account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}