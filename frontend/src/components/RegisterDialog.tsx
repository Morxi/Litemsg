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
import { getMe, getSiteConfig, registerUser } from "@/lib/api";
import { applyUserConfig, clearKeys, derivePublicKey, importUserConfig, saveKeys } from "@/lib/crypto";
import { AlertTriangle, KeyRound, Upload, User, UserMinus } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";
import { InputGroup, InputGroupInput } from "./ui/input-group";

interface RegisterDialogProps {
  open: boolean;
  onSuccess: () => void;
}

type DialogMode = "welcome" | "import" | "config";

const hasStatusCode = (error: unknown): error is { status: number } => {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status: unknown }).status === "number"
  );
};

export default function RegisterDialog({ open, onSuccess }: RegisterDialogProps) {
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [mode, setMode] = useState<DialogMode>("welcome");
  const [privateKeyInput, setPrivateKeyInput] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [isCryptoAvailable, setIsCryptoAvailable] = useState(true);
  const [siteConfig, setSiteConfig] = useState<{ site_name: string } | null>(null);
  const [configFileInput, setConfigFileInput] = useState("");

  const resetDialogState = useCallback(() => {
    setMode("welcome");
    setNickname("");
    setError(null);
    setImportError(null);
    setPrivateKeyInput("");
    setConfigFileInput("");
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (!open) {
      resetDialogState();
    }
  }, [open, resetDialogState]);

  useEffect(() => {
    // Check if crypto.subtle is available
    const cryptoAvailable = !!(window.crypto && window.crypto.subtle);
    setIsCryptoAvailable(cryptoAvailable);
  }, []);

  useEffect(() => {
    // Fetch site configuration when dialog opens
    if (open) {
      getSiteConfig()
        .then(config => setSiteConfig(config))
        .catch(err => {
          console.error("Failed to fetch site config:", err);
          // Use default fallback
          setSiteConfig({ site_name: "litmsg.local" });
        });
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCryptoAvailable) return;

    setIsLoading(true);
    setError(null);

    try {
      if (!nickname.trim()) {
        throw new Error("Nickname is required");
      }

      // Call register API - server generates keys (nickname is sent as-is)
      const response = await registerUser(nickname.trim());

      // Save only keys to localStorage (user info will be fetched from backend)
      saveKeys(response.public_key, response.private_key, {
        nickname: response.nickname,
        userId: response.user_id,
        isAdmin: response.is_admin ?? false,
      });

      console.log("Registration successful:", {
        nickname: response.nickname,
        federatedNickname: response.federated_nickname,
        siteHost: response.site_host,
        userId: response.user_id,
        publicKey: response.public_key.substring(0, 16) + "...",
      });

      // Notify parent component
      onSuccess();
    } catch (err: Error | unknown) {
      console.error("Registration failed:", err);
      const errorMessage = err instanceof Error ? err.message : "Registration failed. Please try again.";
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGuestLogin = () => {
    if (!nickname.trim()) {
      setError("Nickname is required for guest access");
      return;
    }
    
    // Clear any previously stored keys before entering guest mode
    clearKeys();

    // Just save nickname for guest access
    localStorage.setItem("chat_nickname", nickname.trim());
    
    // Notify parent component
    onSuccess();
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
      // Save them temporarily to localStorage so the API call can use them
      saveKeys(publicKey, privateKey);

      // Call getMe to verify the keys and get user info
      try {
        const userInfo = await getMe();

        console.log("Import successful:", {
          nickname: userInfo.nickname,
          siteHost: userInfo.site_host,
          userId: userInfo.id,
          isAdmin: userInfo.is_admin || false,
          publicKey: publicKey.substring(0, 16) + "...",
        });

        // Persist metadata now that we have verified user info
        saveKeys(publicKey, privateKey, {
          nickname: userInfo.nickname,
          userId: userInfo.id,
          isAdmin: userInfo.is_admin ?? false,
          avatar: userInfo.avatar ?? null,
          siteHost: userInfo.site_host,
        });

        // Notify parent component
        onSuccess();
      } catch (apiError: unknown) {
        // Clear the keys if authentication fails
        clearKeys();

        const errorMessage = apiError instanceof Error ? apiError.message : String(apiError);
        const errorStatus = hasStatusCode(apiError) ? apiError.status : undefined;

        if (errorMessage.includes("User not found") || errorStatus === 401) {
          throw new Error("No account found with this private key. The account may have been deleted or the key is invalid.");
        }
        throw apiError;
      }
    } catch (err: Error | unknown) {
      console.error("Import failed:", err);
      const errorMessage = err instanceof Error ? err.message : "Failed to import private key. Please check the key and try again.";
      setImportError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const handleImportConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setImportError(null);

    try {
      if (!configFileInput.trim()) {
        throw new Error("Configuration is required");
      }

      // Import and validate configuration
      const config = importUserConfig(configFileInput);

      // Apply the configuration
      await applyUserConfig(config);

      // Determine if this is a local or remote user
      const currentSite = siteConfig?.site_name || "litmsg.local";
      const userSite = config.metadata?.siteHost;

      let userInfo;
      let isAuthenticated = false;

      try {
        // Try to authenticate with the imported keys
        userInfo = await getMe();
        isAuthenticated = true;
      } catch (apiError) {
        console.log("Authentication failed, treating as remote user:", apiError);
        isAuthenticated = false;
      }

      if (isAuthenticated && userInfo) {
        console.log("Config import successful for local user:", {
          nickname: userInfo.nickname,
          siteHost: userInfo.site_host,
          userId: userInfo.id,
          isAdmin: userInfo.is_admin || false,
        });
      } else {
        console.log("Config import successful for remote user:", {
          nickname: config.metadata?.nickname,
          siteHost: config.metadata?.siteHost,
          publicKey: config.keys.publicKey.substring(0, 16) + "...",
          isRemote: userSite !== currentSite,
        });
      }

      // Notify parent component
      onSuccess();
    } catch (err: Error | unknown) {
      console.error("Config import failed:", err);
      const errorMessage = err instanceof Error ? err.message : "Failed to import configuration. Please check the file and try again.";
      setImportError(errorMessage);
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
      if (mode === "config") {
        setConfigFileInput(content.trim());
      } else {
        setPrivateKeyInput(content.trim());
      }
    };
    reader.readAsText(file);
  };

  const renderWelcomeForm = () => (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 px-4 py-3 rounded text-sm">
          {error}
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="nickname">Nickname</Label>
        <InputGroup>
          <InputGroupInput
            id="nickname"
            type="text"
            placeholder="Enter your nickname"
            value={nickname}
            onChange={e => setNickname(e.target.value)}
            disabled={isLoading}
            autoFocus
          />
        </InputGroup>
      </div>

      {isCryptoAvailable ? (
        <>
          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 px-4 py-3 rounded text-sm">
            <p className="font-medium text-blue-900 dark:text-blue-100 mb-1">
              🔐 Secure Account vs Guest
            </p>
            <ul className="list-disc list-inside text-blue-700 dark:text-blue-300 space-y-1 text-xs">
              <li>
                <strong>Account:</strong> Verified badge, edit/delete history, persistent identity.
              </li>
              <li>
                <strong>Guest:</strong> Send/receive only, no history editing.
              </li>
            </ul>
          </div>

          <div className="flex flex-col space-y-2">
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

            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => setMode("import")}
              disabled={isLoading}
            >
              <KeyRound className="mr-2 h-4 w-4" />
              Import Private Key
            </Button>

            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => setMode("config")}
              disabled={isLoading}
            >
              <Upload className="mr-2 h-4 w-4" />
              Import Configuration
            </Button>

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
          </div>
        </>
      ) : (
        <div className="flex flex-col space-y-2">
          <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 px-4 py-3 rounded text-sm mb-2">
            <p className="font-medium text-yellow-900 dark:text-yellow-100 mb-1">Insecure Context Detected</p>
            <p className="text-yellow-700 dark:text-yellow-300 text-xs">
              Your browser is preventing access to cryptographic functions because the connection is not secure (HTTPS). You can only continue as a guest.
            </p>
          </div>

          <Button type="button" className="w-full" onClick={handleGuestLogin} disabled={isLoading}>
            <UserMinus className="mr-2 h-4 w-4" />
            Continue as Guest
          </Button>
        </div>
      )}
    </form>
  );

  const renderImportForm = () => (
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
        <p className="font-medium text-yellow-900 dark:text-yellow-100 mb-1">⚠️ Security Notice</p>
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
            setMode("welcome");
            setPrivateKeyInput("");
            setImportError(null);
          }}
          disabled={isLoading}
        >
          Back
        </Button>
        <Button type="submit" className="flex-1" disabled={isLoading}>
          {isLoading ? "Importing..." : "Import"}
        </Button>
      </div>
    </form>
  );

  const renderConfigForm = () => (
    <form onSubmit={handleImportConfig} className="space-y-4">
      {importError && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 px-4 py-3 rounded text-sm">
          {importError}
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="configFile">Configuration File</Label>
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Input
              id="configFile"
              type="file"
              accept=".json"
              onChange={handleFileUpload}
              disabled={isLoading}
              className="cursor-pointer"
            />
            <Upload className="h-4 w-4 text-muted-foreground" />
          </div>
          
          {configFileInput && (
            <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 p-3 rounded text-sm">
              <p className="font-medium text-green-800 dark:text-green-200 mb-1">Configuration loaded</p>
              <p className="text-green-700 dark:text-green-300 text-xs">
                File contains user configuration with keys and metadata
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 px-4 py-3 rounded text-xs">
        <p className="font-medium text-blue-900 dark:text-blue-100 mb-1">📋 Configuration Import</p>
        <p className="text-blue-700 dark:text-blue-300">
          Import a complete user configuration file. This includes your private key, nickname, and all user metadata.
          Supports both local and remote user configurations.
        </p>
      </div>

      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          onClick={() => {
            setMode("welcome");
            setConfigFileInput("");
            setImportError(null);
          }}
          disabled={isLoading}
        >
          Back
        </Button>
        <Button type="submit" className="flex-1" disabled={isLoading || !configFileInput}>
          {isLoading ? "Importing..." : "Import Config"}
        </Button>
      </div>
    </form>
  );

  const dialogModes: Record<
    DialogMode,
    {
      title: string;
      description: ReactNode;
      renderContent: () => ReactNode;
    }
  > = {
    welcome: {
      title: "Welcome to NiteChat",
      description: (
        <>
          Choose a nickname to get started.
          {!isCryptoAvailable && (
            <span className="block mt-2 text-yellow-600 dark:text-yellow-400 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Secure features disabled (Insecure Context)
            </span>
          )}
        </>
      ),
      renderContent: renderWelcomeForm,
    },
    import: {
      title: "Import Private Key",
      description: (
        <>
          Enter your private key to restore your account. Your private key is a 64 or 128 character hexadecimal string.
        </>
      ),
      renderContent: renderImportForm,
    },
    config: {
      title: "Import Configuration",
      description: (
        <>
          Upload a complete user configuration file including your keys and metadata. Supports both local and remote user configurations.
        </>
      ),
      renderContent: renderConfigForm,
    },
  };

  const { title, description, renderContent } = dialogModes[mode];

  const handleDialogToggle = (isOpen: boolean) => {
    if (!isOpen) {
      resetDialogState();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogToggle}>
      <DialogContent className="max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {renderContent()}
      </DialogContent>
    </Dialog>
  );
}
