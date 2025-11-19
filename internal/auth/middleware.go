package auth

import (
	"bytes"
	"crypto/ed25519"
	"encoding/hex"
	"fmt"
	"io"
	"log"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/core"
)

// SignatureData represents the data structure that needs to be signed
type SignatureData struct {
	Method    string `json:"method"`
	Path      string `json:"path"`
	Body      string `json:"body"`
	Timestamp int64  `json:"timestamp"`
}

// VerifySignature middleware verifies ed25519 signature for API requests
func VerifySignature(app core.App) func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		// Extract pubkey and signature from headers
		pubkeyHex := e.Request.Header.Get("X-Pubkey")
		signatureHex := e.Request.Header.Get("X-Signature")
		timestamp := e.Request.Header.Get("X-Timestamp")

		if pubkeyHex == "" || signatureHex == "" || timestamp == "" {
			return e.UnauthorizedError("Missing authentication headers", nil)
		}

		// Verify timestamp (prevent replay attacks - 5 minute window)
		var ts int64
		if _, err := fmt.Sscanf(timestamp, "%d", &ts); err != nil {
			return e.UnauthorizedError("Invalid timestamp", err)
		}

		now := time.Now().Unix()
		if now-ts > 300 || ts-now > 300 { // 5 minute window
			return e.UnauthorizedError("Timestamp expired", nil)
		}

		// Decode public key
		pubkey, err := hex.DecodeString(pubkeyHex)
		if err != nil || len(pubkey) != ed25519.PublicKeySize {
			return e.UnauthorizedError("Invalid public key", err)
		}

		// Decode signature
		signature, err := hex.DecodeString(signatureHex)
		if err != nil || len(signature) != ed25519.SignatureSize {
			return e.UnauthorizedError("Invalid signature", err)
		}

		// Read body for signature verification
		body := ""
		if e.Request.Body != nil {
			bodyBytes, err := io.ReadAll(e.Request.Body)
			if err == nil && len(bodyBytes) > 0 {
				body = string(bodyBytes)
				// Restore the body so it can be read again by subsequent handlers
				e.Request.Body = io.NopCloser(bytes.NewBuffer(bodyBytes))
			}
		}

		// Construct message to verify
		message := fmt.Sprintf("%s|%s|%s|%s",
			e.Request.Method,
			e.Request.URL.Path,
			body,
			timestamp,
		)

		// Debug logging
		log.Printf("[Auth] Verifying signature for pubkey: %s", pubkeyHex[:16]+"...")
		log.Printf("[Auth] Message to verify: %s", message)
		log.Printf("[Auth] Message parts: method=%s, path=%s, body_len=%d, ts=%s",
			e.Request.Method, e.Request.URL.Path, len(body), timestamp)

		// Verify signature
		if !ed25519.Verify(pubkey, []byte(message), signature) {
			log.Printf("[Auth] Signature verification FAILED for pubkey: %s", pubkeyHex[:16]+"...")
			return e.UnauthorizedError("Invalid signature", nil)
		}

		// Find user by pubkey
		users, err := app.FindRecordsByFilter(
			"chat_users",
			"pubkey = {:pubkey}",
			"",
			1,
			0,
			map[string]interface{}{"pubkey": pubkeyHex},
		)
		if err != nil || len(users) == 0 {
			return e.UnauthorizedError("User not found", err)
		}

		user := users[0]

		// Store user info in context
		e.Set("authUser", user)
		e.Set("authPubkey", pubkeyHex)
		e.Set("authNickname", user.GetString("nickname"))
		e.Set("isAdmin", user.GetBool("is_admin"))

		log.Printf("[Auth] Request authenticated for user: %s (admin: %v)",
			user.GetString("nickname"),
			user.GetBool("is_admin"))

		return e.Next()
	}
}

// OptionalAuth middleware that doesn't fail if auth is missing
func OptionalAuth(app core.App) func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		pubkeyHex := e.Request.Header.Get("X-Pubkey")

		if pubkeyHex != "" {
			// Try to authenticate but don't fail
			if err := VerifySignature(app)(e); err != nil {
				log.Printf("[OptionalAuth] Auth failed but continuing: %v", err)
			}
		}

		return e.Next()
	}
}

// RequireAdmin middleware ensures user is an admin
func RequireAdmin() func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		isAdmin := e.Get("isAdmin")
		if isAdmin == nil || !isAdmin.(bool) {
			return e.ForbiddenError("Admin access required", nil)
		}
		return e.Next()
	}
}

// GetAuthNickname helper function to get nickname from request context
func GetAuthNickname(e *core.RequestEvent) string {
	if nickname := e.Get("authNickname"); nickname != nil {
		return nickname.(string)
	}
	return ""
}

// GetAuthPubkey helper function to get pubkey from request context
func GetAuthPubkey(e *core.RequestEvent) string {
	if pubkey := e.Get("authPubkey"); pubkey != nil {
		return pubkey.(string)
	}
	return ""
}

// IsAdmin helper function to check if user is admin
func IsAdmin(e *core.RequestEvent) bool {
	if isAdmin := e.Get("isAdmin"); isAdmin != nil {
		return isAdmin.(bool)
	}
	return false
}

// ExtractBotAuth extracts bot authentication from Authorization header
func ExtractBotAuth(authHeader string) (string, bool) {
	if authHeader == "" {
		return "", false
	}

	token := strings.TrimPrefix(authHeader, "Bearer ")
	if token == authHeader || token == "" {
		return "", false
	}

	return token, true
}
