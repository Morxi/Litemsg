package auth

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/pocketbase/pocketbase/core"
)

// GetCurrentUserSite returns the current site name from app config
func GetCurrentUserSite(app core.App) string {
	siteConfig, err := app.FindFirstRecordByData("app_config", "key", "site_name")
	if err != nil || siteConfig == nil {
		return "litmsg.local" // Fallback
	}
	return siteConfig.GetString("value")
}

// GrantDefaultChannelPermissions grants default channel permissions to a new user
func GrantDefaultChannelPermissions(app core.App, pubkey, siteHost string) error {
	// Get all channels
	channels, err := app.FindRecordsByFilter("channels", "active = true", "", 0, 0)
	if err != nil {
		return err
	}

	permCollection, err := app.FindCollectionByNameOrId("user_channel_permissions")
	if err != nil {
		return err
	}

	for _, channel := range channels {
		// Grant read/write permissions for public channels, read-only for private channels
		permission := "read"
		if !channel.GetBool("is_private") {
			permission = "write"
		}

		permRecord := core.NewRecord(permCollection)
		permRecord.Set("pubkey", pubkey)
		permRecord.Set("site_host", siteHost)
		permRecord.Set("channel_id", channel.Id)
		permRecord.Set("permission", permission)

		if err := app.Save(permRecord); err != nil {
			log.Printf("[Auth] Failed to grant permission for channel %s: %v", channel.GetString("name"), err)
		}
	}

	return nil
}

// RegisterRequest represents the registration request body
type RegisterRequest struct {
	Nickname string `json:"nickname"`
}

// RegisterResponse represents the registration response
type RegisterResponse struct {
	UserID     string `json:"user_id"`
	Nickname   string `json:"nickname"`
	PublicKey  string `json:"public_key"`
	PrivateKey string `json:"private_key"`
}

// Register handles anonymous user registration with ed25519 key generation
func Register(e *core.RequestEvent) error {
	var req RegisterRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if req.Nickname == "" {
		return e.BadRequestError("Nickname is required", nil)
	}

	// Get current site name
	siteName := GetCurrentUserSite(e.App)

	// Generate ed25519 key pair
	pubkey, privkey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return e.InternalServerError("Failed to generate keys", err)
	}

	pubkeyHex := hex.EncodeToString(pubkey)
	privkeyHex := hex.EncodeToString(privkey)

	// Create user record
	collection, err := e.App.FindCollectionByNameOrId("chat_users")
	if err != nil {
		return e.InternalServerError("Failed to find chat_users collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("nickname", req.Nickname)
	record.Set("pubkey", pubkeyHex)
	record.Set("site_host", siteName)
	record.Set("is_admin", false)
	record.Set("private_message_policy", "anyone")
	//随机生成一个长密码且永远不会用它登陆
	password := make([]byte, 32)
	rand.Read(password)
	record.Set("password", hex.EncodeToString(password))
	record.Set("email", req.Nickname + "@" + siteName)

	if err := e.App.Save(record); err != nil {
		// Check for uniqueness constraint violations
		errMsg := err.Error()
		if strings.Contains(errMsg, "UNIQUE constraint failed") {
			if strings.Contains(errMsg, "nickname") {
				return e.BadRequestError("Nickname already taken. Please choose a different nickname.", nil)
			}
			if strings.Contains(errMsg, "site_host") {
				// This shouldn't normally happen, but handle it gracefully
				return e.InternalServerError("Site configuration conflict. Please try again.", nil)
			}
		}
		return e.InternalServerError("Failed to create user", err)
	}

	// Grant default channel permissions
	if err := GrantDefaultChannelPermissions(e.App, pubkeyHex, siteName); err != nil {
		log.Printf("[Auth] Warning: Failed to grant default channel permissions: %v", err)
	}

	// Create federated nickname for display
	federatedNickname := fmt.Sprintf("%s@%s", req.Nickname, siteName)

	log.Printf("[Auth] New user registered: %s (site: %s, pubkey: %s)", req.Nickname, siteName, pubkeyHex[:16]+"...")

	// Return both keys - client must store private key securely
	return e.JSON(http.StatusOK, map[string]interface{}{
		"user_id":            record.Id,
		"nickname":           req.Nickname,
		"federated_nickname": federatedNickname,
		"site_host":          siteName,
		"public_key":         pubkeyHex,
		"private_key":        privkeyHex,
		"is_admin":           false,
	})
}

// RegisterExistingUser registers the caller using their current pubkey/signature (no key generation).
// This is used when a user imports keys on a new Homeland server.
func RegisterExistingUser(e *core.RequestEvent) error {
	// Verify the signature first (this also normalizes the body for binding)
	pubkeyHex, err := VerifyRequestSignatureOnly(e.Request)
	if err != nil {
		return err
	}

	var req RegisterRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if req.Nickname == "" {
		return e.BadRequestError("Nickname is required", nil)
	}

	// Check if the user already exists
	users, err := e.App.FindRecordsByFilter(
		"chat_users",
		"pubkey = {:pubkey}",
		"",
		1,
		0,
		map[string]interface{}{"pubkey": pubkeyHex},
	)
	if err != nil {
		return e.InternalServerError("Failed to query existing users", err)
	}

	if len(users) > 0 {
		user := users[0]
		return e.JSON(http.StatusOK, map[string]interface{}{
			"user_id":            user.Id,
			"nickname":           user.GetString("nickname"),
			"federated_nickname": user.GetString("nickname") + "@" + user.GetString("site_host"),
			"site_host":          user.GetString("site_host"),
			"public_key":         user.GetString("pubkey"),
			"is_admin":           user.GetBool("is_admin"),
			"was_created":        false,
			
		})
	}

	siteName := GetCurrentUserSite(e.App)

	collection, err := e.App.FindCollectionByNameOrId("chat_users")
	if err != nil {
		return e.InternalServerError("Failed to find chat_users collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("nickname", req.Nickname)
	record.Set("pubkey", pubkeyHex)
	record.Set("site_host", siteName)
	record.Set("is_admin", false)
	record.Set("private_message_policy", "anyone")
	record.Set("email", req.Nickname + "@" + siteName)
	//随机生成一个长密码且永远不会用它登陆
	password := make([]byte, 32)
	rand.Read(password)
	record.Set("password", hex.EncodeToString(password))
	if err := e.App.Save(record); err != nil {
		// Check for uniqueness constraint violations
		errMsg := err.Error()
		if strings.Contains(errMsg, "UNIQUE constraint failed") {
			if strings.Contains(errMsg, "nickname") {
				return e.BadRequestError("Nickname already taken. Please choose a different nickname.", nil)
			}
			if strings.Contains(errMsg, "site_host") {
				// This shouldn't normally happen, but handle it gracefully
				return e.InternalServerError("Site configuration conflict. Please try again.", nil)
			}
		}
		return e.InternalServerError("Failed to create user", err)
	}

	if err := GrantDefaultChannelPermissions(e.App, pubkeyHex, siteName); err != nil {
		log.Printf("[Auth] Warning: Failed to grant default channel permissions for existing key: %v", err)
	}

	federatedNickname := fmt.Sprintf("%s@%s", req.Nickname, siteName)

	log.Printf("[Auth] Existing key registered on homeland: %s (site: %s, pubkey: %s)",
		req.Nickname, siteName, pubkeyHex[:16]+"...")

	return e.JSON(http.StatusOK, map[string]interface{}{
		"user_id":            record.Id,
		"nickname":           req.Nickname,
		"federated_nickname": federatedNickname,
		"site_host":          siteName,
		"public_key":         pubkeyHex,
		"is_admin":           false,
		"was_created":        true,
	})
}

// GetUserInfo returns information about the authenticated user
func GetUserInfo(e *core.RequestEvent) error {
	authUser := e.Get("authUser")
	if authUser == nil {
		return e.UnauthorizedError("Not authenticated", nil)
	}

	user, ok := authUser.(*core.Record)
	if !ok {
		return e.InternalServerError("Invalid user context", nil)
	}

	siteHost := user.GetString("site_host")
	federatedNickname := user.GetString("nickname")
	if siteHost != "" {
		federatedNickname = user.GetString("nickname") + "@" + siteHost
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":                 user.Id,
		"nickname":           user.GetString("nickname"),
		"federated_nickname": federatedNickname,
		"site_host":          siteHost,
		"pubkey":             user.GetString("pubkey"),
		"is_admin":           user.GetBool("is_admin"),
		"avatar":             user.GetString("avatar"),
		"created":            user.GetDateTime("created").Time(),
	})
}

// UpdateNickname allows users to update their nickname
func UpdateNickname(e *core.RequestEvent) error {
	authUser := e.Get("authUser")
	if authUser == nil {
		return e.UnauthorizedError("Not authenticated", nil)
	}

	user, ok := authUser.(*core.Record)
	if !ok {
		return e.InternalServerError("Invalid user context", nil)
	}

	var req struct {
		Nickname string `json:"nickname"`
	}
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if req.Nickname == "" {
		return e.BadRequestError("Nickname is required", nil)
	}

	user.Set("nickname", req.Nickname)
	if err := e.App.Save(user); err != nil {
		return e.InternalServerError("Failed to update nickname", err)
	}

	log.Printf("[Auth] User updated nickname to: %s", req.Nickname)

	return e.JSON(http.StatusOK, map[string]interface{}{
		"nickname": req.Nickname,
	})
}


// UpdateAvatar allows users to update their avatar URL or clear it
func UpdateAvatar(e *core.RequestEvent) error {
	authUser := e.Get("authUser")
	if authUser == nil {
		return e.UnauthorizedError("Not authenticated", nil)
	}

	user, ok := authUser.(*core.Record)
	if !ok {
		return e.InternalServerError("Invalid user context", nil)
	}

	var req struct {
		Avatar *string `json:"avatar"`
	}
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	avatarValue := ""
	if req.Avatar != nil {
		avatarValue = strings.TrimSpace(*req.Avatar)
		if len(avatarValue) > 1024 {
			return e.BadRequestError("Avatar URL is too long", nil)
		}
	}

	user.Set("avatar", avatarValue)
	if err := e.App.Save(user); err != nil {
		return e.InternalServerError("Failed to update avatar", err)
	}

	log.Printf("[Auth] User updated avatar (set: %t)", avatarValue != "")

	return e.JSON(http.StatusOK, map[string]interface{}{
		"avatar": avatarValue,
	})
}
