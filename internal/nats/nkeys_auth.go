package nats

import (
	"fmt"
	"io/ioutil"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/nats-io/jwt/v2"
	"github.com/nats-io/nkeys"
)

// NKeysAuth manages NATS NKeys authentication
type NKeysAuth struct {
	config         ServerConfig
	operatorKP     nkeys.KeyPair
	systemAccountKP nkeys.KeyPair
	systemUserKP   nkeys.KeyPair
}

// NewNKeysAuth creates a new NKeys authentication manager
func NewNKeysAuth(config ServerConfig) (*NKeysAuth, error) {
	na := &NKeysAuth{
		config: config,
	}

	// Create directories if they don't exist
	if err := na.createDirectories(); err != nil {
		return nil, fmt.Errorf("failed to create directories: %w", err)
	}

	// Generate or load NKeys if enabled
	if config.EnableNKeysAuth {
		if err := na.setupNKeys(); err != nil {
			return nil, fmt.Errorf("failed to setup NKeys: %w", err)
		}

		if na.config.EnableNKeysLogging {
			log.Printf("[NKeysAuth] NKeys authentication setup completed2 ")
		}
	}

	return na, nil
}

// createDirectories creates necessary directories for NKeys and JWTs
func (na *NKeysAuth) createDirectories() error {
	if na.config.AccountsJwtDir != "" {
		if err := os.MkdirAll(na.config.AccountsJwtDir, 0755); err != nil {
			return fmt.Errorf("failed to create accounts JWT directory: %w", err)
		}
	}

	if na.config.NkeysDir != "" {
		if err := os.MkdirAll(na.config.NkeysDir, 0700); err != nil {
			return fmt.Errorf("failed to create NKeys directory: %w", err)
		}
	}

	return nil
}

// setupNKeys sets up NKeys for authentication
func (na *NKeysAuth) setupNKeys() error {
	var err error

	// Setup Operator KeyPair
	if na.config.OperatorKeyFile != "" {
		na.operatorKP, err = na.loadOrCreateKeyPair(na.config.OperatorKeyFile, nkeys.PrefixByteOperator)
		if err != nil {
			return fmt.Errorf("failed to setup operator key: %w", err)
		}
	}

	// Setup System Account KeyPair
	if na.config.SystemAccountKeyFile != "" {
		na.systemAccountKP, err = na.loadOrCreateKeyPair(na.config.SystemAccountKeyFile, nkeys.PrefixByteAccount)
		if err != nil {
			return fmt.Errorf("failed to setup system account key: %w", err)
		}
	}

	// Setup System User KeyPair
	if na.config.SystemUserKeyFile != "" {
		na.systemUserKP, err = na.loadOrCreateKeyPair(na.config.SystemUserKeyFile, nkeys.PrefixByteUser)
		if err != nil {
			return fmt.Errorf("failed to setup system user key: %w", err)
		}
	}

	// Generate default keys if requested
	if na.config.GenerateDefaultKeys && (na.operatorKP == nil || na.systemAccountKP == nil || na.systemUserKP == nil) {
		if err := na.generateDefaultKeys(); err != nil {
			return fmt.Errorf("failed to generate default keys: %w", err)
		}
	}

	return nil
}

// loadOrCreateKeyPair loads an existing keypair or creates a new one
func (na *NKeysAuth) loadOrCreateKeyPair(keyFile string, prefix nkeys.PrefixByte) (nkeys.KeyPair, error) {
	// Check if file exists
	if _, err := os.Stat(keyFile); err == nil {
		// Load existing key
		keyData, err := ioutil.ReadFile(keyFile)
		if err != nil {
			return nil, fmt.Errorf("failed to read key file %s: %w", keyFile, err)
		}

		kp, err := nkeys.FromSeed(keyData)
		if err != nil {
			return nil, fmt.Errorf("failed to parse key from file %s: %w", keyFile, err)
		}

		if na.config.EnableNKeysLogging {
			log.Printf("[NKeysAuth] Loaded existing key from %s", keyFile)
		}
		return kp, nil
	}

	// Generate new key
	kp, err := nkeys.CreatePair(prefix)
	if err != nil {
		return nil, fmt.Errorf("failed to create keypair with prefix %c: %w", prefix, err)
	}

	// Save key to file
	seed, err := kp.Seed()
	if err != nil {
		return nil, fmt.Errorf("failed to extract seed: %w", err)
	}

	// Create directory if it doesn't exist
	if err := os.MkdirAll(filepath.Dir(keyFile), 0700); err != nil {
		return nil, fmt.Errorf("failed to create directory for key file: %w", err)
	}

	if err := ioutil.WriteFile(keyFile, seed, 0600); err != nil {
		return nil, fmt.Errorf("failed to save key to file %s: %w", keyFile, err)
	}

	pubKey, err := kp.PublicKey()
	if err != nil {
		return nil, fmt.Errorf("failed to get public key: %w", err)
	}

	if na.config.EnableNKeysLogging {
		log.Printf("[NKeysAuth] Generated new %c keypair and saved to %s (public: %s)", prefix, keyFile, pubKey)
	}

	return kp, nil
}

// generateDefaultKeys generates default operator, account, and user keys
func (na *NKeysAuth) generateDefaultKeys() error {
	// Generate operator key if not present
	if na.operatorKP == nil {
		operatorKeyFile := filepath.Join(na.config.NkeysDir, "operator.nk")
		na.config.OperatorKeyFile = operatorKeyFile
		na.operatorKP, _ = na.loadOrCreateKeyPair(operatorKeyFile, nkeys.PrefixByteOperator)
	}

	// Generate system account key if not present
	if na.systemAccountKP == nil {
		systemAccountKeyFile := filepath.Join(na.config.NkeysDir, "system_account.nk")
		na.config.SystemAccountKeyFile = systemAccountKeyFile
		na.systemAccountKP, _ = na.loadOrCreateKeyPair(systemAccountKeyFile, nkeys.PrefixByteAccount)
	}

	// Generate system user key if not present
	if na.systemUserKP == nil {
		systemUserKeyFile := filepath.Join(na.config.NkeysDir, "system_user.nk")
		na.config.SystemUserKeyFile = systemUserKeyFile
		na.systemUserKP, _ = na.loadOrCreateKeyPair(systemUserKeyFile, nkeys.PrefixByteUser)
	}

	return nil
}


// parsePermissions parses permission string into NATS permissions
func (na *NKeysAuth) parsePermissions(permStr string) []string {
	if permStr == "" {
		return []string{"publish", "subscribe"}
	}

	// Simple parsing - in production you'd want more robust parsing
	permissions := []string{}
	permStr = strings.ToLower(permStr)

	for _, perm := range strings.Split(permStr, ",") {
		perm = strings.TrimSpace(perm)
		switch perm {
		case "publish", "pub":
			permissions = append(permissions, "publish")
		case "subscribe", "sub":
			permissions = append(permissions, "subscribe")
		case "admin":
			permissions = append(permissions, "admin")
		}
	}

	if len(permissions) == 0 {
		permissions = []string{"publish", "subscribe"}
	}

	return permissions
}

// GetAuthConfig returns the NKeys configuration for the NATS server
func (na *NKeysAuth) GetAuthConfig() map[string]interface{} {
	config := make(map[string]interface{})

	if na.operatorKP != nil {
		if pubKey, err := na.operatorKP.PublicKey(); err == nil {
			config["operator"] = pubKey
		}
	}

	if na.systemAccountKP != nil {
		if pubKey, err := na.systemAccountKP.PublicKey(); err == nil {
			config["system_account"] = pubKey
		}
	}

	if na.systemUserKP != nil {
		if pubKey, err := na.systemUserKP.PublicKey(); err == nil {
			config["system_user"] = pubKey
		}
	}

	return config
}

// GetSystemCredentials returns system account and user credentials for internal connections
func (na *NKeysAuth) GetSystemCredentials() (string, error) {
	if !na.config.EnableNKeysAuth || na.systemUserKP == nil {
		return "", nil // No credentials needed if auth is disabled
	}

	// Get required keys
	userSeed, err := na.systemUserKP.Seed()
	if err != nil {
		return "", fmt.Errorf("failed to get system user seed: %w", err)
	}

	if na.systemAccountKP == nil {
		return "", fmt.Errorf("system account key pair not available")
	}

	// Generate a user JWT for the system user
	userPubKey, err := na.systemUserKP.PublicKey()
	if err != nil {
		return "", fmt.Errorf("failed to get system user public key: %w", err)
	}

	// Create a basic user claim with full permissions
	userClaim := jwt.NewUserClaims(userPubKey)
	userClaim.IssuerAccount, _ = na.systemAccountKP.PublicKey()
	userClaim.Name = "System User"
	userClaim.Pub.Allow = []string{">"} // Full publish and subscribe permissions
	userClaim.Sub.Allow = []string{">"}

	// Sign the user JWT
	userJWT, err := userClaim.Encode(na.systemAccountKP)
	if err != nil {
		return "", fmt.Errorf("failed to encode system user JWT: %w", err)
	}

	// Write JWT and seed to separate files for better flexibility
	jwtFile := filepath.Join(na.config.NkeysDir, "sys.jwt")
	seedFile := filepath.Join(na.config.NkeysDir, "sys.nk")

	// Write JWT file
	if err := ioutil.WriteFile(jwtFile, []byte(userJWT), 0600); err != nil {
		return "", fmt.Errorf("failed to write JWT file: %w", err)
	}

	// Write seed file (just the NKey seed)
	if err := ioutil.WriteFile(seedFile, []byte(userSeed), 0600); err != nil {
		return "", fmt.Errorf("failed to write seed file: %w", err)
	}

	// Return the JWT file path for use with nats.UserCredentials()
	// The client code can use the separate JWT and seed files as needed
	return jwtFile, nil
}

// GetSystemSeed returns the system user NKey seed file path
func (na *NKeysAuth) GetSystemSeed() (string, error) {
	if !na.config.EnableNKeysAuth || na.systemUserKP == nil {
		return "", nil
	}

	userSeed, err := na.systemUserKP.Seed()
	if err != nil {
		return "", fmt.Errorf("failed to get system user seed: %w", err)
	}

	seedFile := filepath.Join(na.config.NkeysDir, "sys.nk")
	if err := ioutil.WriteFile(seedFile, []byte(userSeed), 0600); err != nil {
		return "", fmt.Errorf("failed to write seed file: %w", err)
	}

	return seedFile, nil
}

// generateSystemAccountJWT generates a system account JWT
func (na *NKeysAuth) generateSystemAccountJWT() (string, error) {
	if na.systemAccountKP == nil {
		return "", fmt.Errorf("system account key pair not available")
	}

	// Get system account public key
	systemAccountPubKey, err := na.systemAccountKP.PublicKey()
	if err != nil {
		return "", fmt.Errorf("failed to get system account public key: %w", err)
	}

	// Create an account claim
	accountClaim := jwt.NewAccountClaims(systemAccountPubKey)
	accountClaim.Name = "System Account"

	// Set signing key for users
	if na.systemUserKP != nil {
		systemUserPubKey, err := na.systemUserKP.PublicKey()
		if err != nil {
			return "", fmt.Errorf("failed to get system user public key: %w", err)
		}
		accountClaim.SigningKeys.Add(systemUserPubKey)
	}

	// Sign the account JWT with operator key (if available)
	if na.operatorKP != nil {
		return accountClaim.Encode(na.operatorKP)
	} else {
		// If no operator key, sign with system account key itself
		return accountClaim.Encode(na.systemAccountKP)
	}
}

// IsEnabled returns whether NKeys authentication is enabled
func (na *NKeysAuth) IsEnabled() bool {
	return na.config.EnableNKeysAuth
}

// Cleanup removes temporary files
func (na *NKeysAuth) Cleanup() {
	credFile := filepath.Join(na.config.NkeysDir, "sys.creds")
	os.Remove(credFile)
}

// GenerateUserKeyPair generates a new user key pair for external clients
func (na *NKeysAuth) GenerateUserKeyPair(userID string) (nkeys.KeyPair, string, error) {
	if !na.IsEnabled() {
		return nil, "", fmt.Errorf("NKeys authentication is not enabled")
	}

	userKP, err := nkeys.CreatePair(nkeys.PrefixByteUser)
	if err != nil {
		return nil, "", fmt.Errorf("failed to create user keypair: %w", err)
	}

	pubKey, err := userKP.PublicKey()
	if err != nil {
		return nil, "", fmt.Errorf("failed to get public key: %w", err)
	}

	// Save key to file if directory is configured
	if na.config.NkeysDir != "" {
		keyFile := filepath.Join(na.config.NkeysDir, fmt.Sprintf("%s.nk", userID))
		seed, err := userKP.Seed()
		if err != nil {
			return nil, "", fmt.Errorf("failed to extract seed: %w", err)
		}

		if err := ioutil.WriteFile(keyFile, seed, 0600); err != nil {
			return nil, "", fmt.Errorf("failed to save user key: %w", err)
		}

		if na.config.EnableNKeysLogging {
			log.Printf("[NKeysAuth] Generated user keypair for %s and saved to %s", userID, keyFile)
		}
	}

	return userKP, pubKey, nil
}

// ValidateKeyPair validates if a key pair is valid
func (na *NKeysAuth) ValidateKeyPair(seed []byte) (nkeys.KeyPair, error) {
	kp, err := nkeys.FromSeed(seed)
	if err != nil {
		return nil, fmt.Errorf("invalid key pair: %w", err)
	}

	// Test the key pair
	pubKey, err := kp.PublicKey()
	if err != nil {
		return nil, fmt.Errorf("failed to extract public key: %w", err)
	}

	// Verify the public key format
	if len(pubKey) == 0 {
		return nil, fmt.Errorf("invalid public key format")
	}

	return kp, nil
}

// GetAuthStats returns authentication statistics
func (na *NKeysAuth) GetAuthStats() map[string]interface{} {
	stats := make(map[string]interface{})
	stats["enabled"] = na.IsEnabled()
	stats["operator_key_file"] = na.config.OperatorKeyFile
	stats["system_account_key_file"] = na.config.SystemAccountKeyFile
	stats["system_user_key_file"] = na.config.SystemUserKeyFile
	stats["accounts_jwt_dir"] = na.config.AccountsJwtDir
	stats["nkeys_dir"] = na.config.NkeysDir
	stats["auto_resolve_nkeys"] = na.config.AutoResolveNKeys
	stats["allow_anonymous"] = na.config.AllowAnonymous
	stats["enable_authz"] = na.config.EnableAuthz
	stats["default_permissions"] = na.config.DefaultUserPermissions

	if na.operatorKP != nil {
		if pubKey, err := na.operatorKP.PublicKey(); err == nil {
			stats["operator_public_key"] = pubKey
		}
	}

	if na.systemAccountKP != nil {
		if pubKey, err := na.systemAccountKP.PublicKey(); err == nil {
			stats["system_account_public_key"] = pubKey
		}
	}

	if na.systemUserKP != nil {
		if pubKey, err := na.systemUserKP.PublicKey(); err == nil {
			stats["system_user_public_key"] = pubKey
		}
	}

	return stats
}