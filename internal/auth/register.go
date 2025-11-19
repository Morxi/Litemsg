package auth

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"log"
	"net/http"

	"github.com/pocketbase/pocketbase/core"
)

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

	// Check if nickname already exists
	existing, err := e.App.FindRecordsByFilter(
		"chat_users",
		"nickname = {:nickname}",
		"",
		1,
		0,
		map[string]interface{}{"nickname": req.Nickname},
	)
	if err != nil {
		return e.InternalServerError("Failed to check existing user", err)
	}
	if len(existing) > 0 {
		return e.BadRequestError("Nickname already taken", nil)
	}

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
	record.Set("is_admin", false)

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to create user", err)
	}

	log.Printf("[Auth] New user registered: %s (pubkey: %s)", req.Nickname, pubkeyHex[:16]+"...")

	// Return both keys - client must store private key securely
	return e.JSON(http.StatusOK, map[string]interface{}{
		"user_id":     record.Id,
		"nickname":    req.Nickname,
		"public_key":  pubkeyHex,
		"private_key": privkeyHex,
		"is_admin":    false,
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

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":       user.Id,
		"nickname": user.GetString("nickname"),
		"pubkey":   user.GetString("pubkey"),
		"is_admin": user.GetBool("is_admin"),
		"avatar":   user.GetString("avatar"),
		"created":  user.GetDateTime("created").Time(),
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

	// Check if new nickname already exists
	existing, err := e.App.FindRecordsByFilter(
		"chat_users",
		"nickname = {:nickname} && id != {:id}",
		"",
		1,
		0,
		map[string]interface{}{
			"nickname": req.Nickname,
			"id":       user.Id,
		},
	)
	if err != nil {
		return e.InternalServerError("Failed to check existing nickname", err)
	}
	if len(existing) > 0 {
		return e.BadRequestError("Nickname already taken", nil)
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
