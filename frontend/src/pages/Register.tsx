import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { register, getMe } from "@/lib/api";
import { saveKeys, derivePublicKey } from "@/lib/crypto";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { User, UserMinus, KeyRound, Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export default function Register() {
  const navigate = useNavigate();
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [privateKeyInput, setPrivateKeyInput] = useState("");
  const [importError, setImportError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      if (!nickname.trim()) {
        throw new Error("Nickname is required");
      }

      // Call register API - server generates keys
      const response = await register(nickname.trim());

      // Save keys to localStorage
      saveKeys(
        response.public_key,
        response.private_key,
        response.nickname,
        response.user_id
      );

      console.log("Registration successful:", {
        nickname: response.nickname,
        userId: response.user_id,
        publicKey: response.public_key.substring(0, 16) + "...",
      });

      // Navigate to dashboard
      navigate("/");
    } catch (err: any) {
      console.error("Registration failed:", err);
      setError(err.message || "Registration failed. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleGuestLogin = () => {
    if (!nickname.trim()) {
      setError("Nickname is required for guest access");
      return;
    }
    
    // Just save nickname for guest access
    localStorage.setItem("chat_nickname", nickname.trim());
    // Navigate to dashboard - context will pick up the nickname
    navigate("/");
    // Force reload to update context if needed
    window.location.reload();
  };

  const handleImportKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setImportError(null);

    try {
      if (!privateKeyInput.trim()) {
        throw new Error("Private key is required");
      }

      // Validate private key format (should be hex string)
      const privateKey = privateKeyInput.trim();
      if (!/^[0-9a-fA-F]+$/.test(privateKey)) {
        throw new Error("Invalid private key format. Should be a hexadecimal string.");
      }

      // Validate key length (32 bytes = 64 hex chars, or 64 bytes = 128 hex chars for Go format)
      if (privateKey.length !== 64 && privateKey.length !== 128) {
        throw new Error("Invalid private key length. Expected 64 or 128 hex characters.");
      }

      // Derive public key from private key
      const publicKey = await derivePublicKey(privateKey);
      console.log("Derived public key:", publicKey.substring(0, 16) + "...");

      // Try to authenticate with the derived keys
      // First, save them temporarily to localStorage so the API call can use them
      const tempNickname = "temp"; // We'll get the real nickname from the server
      const tempUserId = "temp";
      saveKeys(publicKey, privateKey, tempNickname, tempUserId);

      // Call getMe to verify the keys and get user info
      try {
        const userInfo = await getMe();
        
        // Update with actual user info
        saveKeys(publicKey, privateKey, userInfo.nickname, userInfo.id);

        console.log("Import successful:", {
          nickname: userInfo.nickname,
          userId: userInfo.id,
          publicKey: publicKey.substring(0, 16) + "...",
        });

        // Navigate to dashboard
        navigate("/");
      } catch (apiError: any) {
        // Clear the temporary keys
        localStorage.clear();
        
        if (apiError.message?.includes("User not found") || apiError.status === 401) {
          throw new Error("No account found with this private key. The account may have been deleted or the key is invalid.");
        }
        throw apiError;
      }
    } catch (err: any) {
      console.error("Import failed:", err);
      setImportError(err.message || "Failed to import private key. Please check the key and try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      setPrivateKeyInput(content.trim());
    };
    reader.readAsText(file);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Welcome to LiteMsg</CardTitle>
          <CardDescription>
            Choose a nickname to get started. You can create a secure account or continue as a guest.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            {error && (
              <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 px-4 py-3 rounded">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="nickname">Nickname</Label>
              <Input
                id="nickname"
                type="text"
                placeholder="Enter your nickname"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                disabled={isLoading}
                autoFocus
              />
            </div>

            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 px-4 py-3 rounded text-sm">
              <p className="font-medium text-blue-900 dark:text-blue-100 mb-1">
                🔐 Secure Account vs Guest
              </p>
              <ul className="list-disc list-inside text-blue-700 dark:text-blue-300 space-y-1">
                <li><strong>Account:</strong> Verified badge, edit/delete history, persistent identity.</li>
                <li><strong>Guest:</strong> Send/receive only, no history editing.</li>
              </ul>
            </div>
          </CardContent>

          <CardFooter className="flex flex-col space-y-3">
            <Button type="submit" className="w-full" disabled={isLoading}>
              <User className="mr-2 h-4 w-4" />
              {isLoading ? "Creating Account..." : "Create Secure Account"}
            </Button>
            
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">Or</span>
              </div>
            </div>

            <Dialog open={isImportOpen} onOpenChange={setIsImportOpen}>
              <DialogTrigger asChild>
                <Button 
                  type="button" 
                  variant="outline" 
                  className="w-full" 
                  disabled={isLoading}
                >
                  <KeyRound className="mr-2 h-4 w-4" />
                  Import Private Key
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>Import Private Key</DialogTitle>
                  <DialogDescription>
                    Enter your private key to restore your account. Your private key is a 64 or 128 character hexadecimal string.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleImportKey} className="space-y-4">
                  {importError && (
                    <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 px-4 py-3 rounded text-sm">
                      {importError}
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="privateKey">Private Key</Label>
                    <Input
                      id="privateKey"
                      type="text"
                      placeholder="Enter your private key (hex)"
                      value={privateKeyInput}
                      onChange={(e) => setPrivateKeyInput(e.target.value)}
                      disabled={isLoading}
                      className="font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="fileUpload" className="text-sm text-muted-foreground">
                      Or upload a key file:
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="fileUpload"
                        type="file"
                        accept=".txt"
                        onChange={handleFileUpload}
                        disabled={isLoading}
                        className="cursor-pointer"
                      />
                      <Upload className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>

                  <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 px-4 py-3 rounded text-xs">
                    <p className="font-medium text-yellow-900 dark:text-yellow-100 mb-1">
                      ⚠️ Security Notice
                    </p>
                    <p className="text-yellow-700 dark:text-yellow-300">
                      Your private key will be stored in your browser's local storage. Make sure you're on a trusted device.
                    </p>
                  </div>

                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        setIsImportOpen(false);
                        setPrivateKeyInput("");
                        setImportError(null);
                      }}
                      disabled={isLoading}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" className="flex-1" disabled={isLoading}>
                      {isLoading ? "Importing..." : "Import"}
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>

            <Button 
              type="button" 
              variant="outline" 
              className="w-full" 
              onClick={handleGuestLogin}
              disabled={isLoading}
            >
              <UserMinus className="mr-2 h-4 w-4" />
              Continue as Guest
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}

