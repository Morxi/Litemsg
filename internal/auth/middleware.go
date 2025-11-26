package auth

import (
	"bytes"
	"crypto/ed25519"
	"encoding/hex"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// SignatureData represents the data structure that needs to be signed
type SignatureData struct {
	Method    string `json:"method"`
	Path      string `json:"path"`
	Body      string `json:"body"`
	Timestamp int64  `json:"timestamp"`
}

// VerifyRequestSignatureOnly verifies the signature headers and request payload without checking user existence.
// It returns the lowercase pubkey hex string if the signature is valid.
func VerifyRequestSignatureOnly(r *http.Request) (string, error) {
	pubkeyHex := r.Header.Get("X-Pubkey")
	signatureHex := r.Header.Get("X-Signature")
	timestamp := r.Header.Get("X-Timestamp")

	if pubkeyHex == "" || signatureHex == "" || timestamp == "" {
		return "", apis.NewUnauthorizedError("Missing authentication headers", nil)
	}

	// Normalize pubkey for consistent DB lookups
	pubkeyHex = strings.ToLower(pubkeyHex)

	// Verify timestamp (prevent replay attacks - 24 hour window)
	var ts int64
	if _, err := fmt.Sscanf(timestamp, "%d", &ts); err != nil {
		return "", apis.NewUnauthorizedError("Invalid timestamp", err)
	}

	now := time.Now().Unix()
	if now-ts > 86400 || ts-now > 300 { // 24 hour past window, 5 minute future window
		return "", apis.NewUnauthorizedError("Timestamp expired", nil)
	}

	// Decode public key
	pubkey, err := hex.DecodeString(pubkeyHex)
	if err != nil || len(pubkey) != ed25519.PublicKeySize {
		return "", apis.NewUnauthorizedError("Invalid public key", err)
	}

	// Decode signature
	signature, err := hex.DecodeString(signatureHex)
	if err != nil || len(signature) != ed25519.SignatureSize {
		return "", apis.NewUnauthorizedError("Invalid signature", err)
	}

	// Read body for signature verification
	// For multipart/form-data (file uploads), use empty body for signature
	body := ""
	contentType := r.Header.Get("Content-Type")
	isMultipart := strings.HasPrefix(contentType, "multipart/form-data")

	if !isMultipart && r.Body != nil {
		bodyBytes, err := io.ReadAll(r.Body)
		if err == nil && len(bodyBytes) > 0 {
			body = string(bodyBytes)
			// Restore the body so it can be read again by subsequent handlers
			r.Body = io.NopCloser(bytes.NewBuffer(bodyBytes))
		}
	}

	// Construct message to verify
	message := fmt.Sprintf("%s|%s|%s|%s",
		r.Method,
		r.URL.Path,
		body,
		timestamp,
	)

	// Debug logging (without sensitive data)
	log.Printf("[Auth] Verifying signature for pubkey: %s", pubkeyHex[:16]+"...")
	log.Printf("[Auth] Request: method=%s, path=%s, body_len=%d, multipart=%v, ts=%s",
		r.Method, r.URL.Path, len(body), isMultipart, timestamp)

	// Verify signature
	if !ed25519.Verify(pubkey, []byte(message), signature) {
		log.Printf("[Auth] Signature verification FAILED for pubkey: %s", pubkeyHex[:16]+"...")
		return "", apis.NewUnauthorizedError("Invalid signature", nil)
	}

	return pubkeyHex, nil
}

// VerifyRequest verifies ed25519 signature from request headers and returns the user record
func VerifyRequest(app core.App, r *http.Request) (*core.Record, error) {
	pubkeyHex, err := VerifyRequestSignatureOnly(r)
	if err != nil {
		return nil, err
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
		// User not found, attempt auto-registration if enabled
		return createAutoRegisteredUser(app, pubkeyHex)
	}

	return users[0], nil
}

// VerifySignature middleware verifies ed25519 signature for API requests
func VerifySignature(app core.App) func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		user, err := VerifyRequest(app, e.Request)
		if err != nil {
			return err
		}

		// Store user info in context
		e.Set("authUser", user)
		e.Set("authPubkey", user.GetString("pubkey"))
		e.Set("authNickname", user.GetString("nickname"))
		e.Set("authSiteHost", user.GetString("site_host"))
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

// GetAuthSiteHost helper function to get site_host from request context
func GetAuthSiteHost(e *core.RequestEvent) string {
	if siteHost := e.Get("authSiteHost"); siteHost != nil {
		return siteHost.(string)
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

// GetAuthenticatedUser returns the authenticated user stored by VerifySignature
// or performs on-demand verification when the middleware hasn't executed yet.
func GetAuthenticatedUser(e *core.RequestEvent) (*core.Record, error) {
	if e == nil {
		return nil, apis.NewUnauthorizedError("Authentication required", nil)
	}

	if user := e.Get("authUser"); user != nil {
		if record, ok := user.(*core.Record); ok {
			return record, nil
		}
	}

	user, err := VerifyRequest(e.App, e.Request)
	if err != nil {
		return nil, err
	}

	// Cache auth context for the remainder of the request lifecycle.
	e.Set("authUser", user)
	e.Set("authPubkey", user.GetString("pubkey"))
	e.Set("authNickname", user.GetString("nickname"))
	e.Set("authSiteHost", user.GetString("site_host"))
	e.Set("isAdmin", user.GetBool("is_admin"))

	return user, nil
}

// GetRequestSignature exposes the raw signature headers for the current request.
func GetRequestSignature(e *core.RequestEvent) (string, string) {
	if e == nil || e.Request == nil {
		return "", ""
	}

	pubkey := strings.ToLower(e.Request.Header.Get("X-Pubkey"))
	signature := e.Request.Header.Get("X-Signature")
	if pubkey == "" || signature == "" {
		return "", ""
	}

	return pubkey, signature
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

// GetAutoRegisterConfig returns the value of allow_auto_register configuration
func GetAutoRegisterConfig(app core.App) bool {
	configRecord, err := app.FindFirstRecordByData("app_config", "key", "allow_auto_register")
	if err != nil || configRecord == nil {
		return false // Default to disabled for security
	}

	value := configRecord.GetString("value")
	return value == "true" || value == "1" || value == "yes"
}

// createAutoRegisteredUser creates a new user record when auto-registration is enabled
func createAutoRegisteredUser(app core.App, pubkeyHex string) (*core.Record, error) {
	// Check if auto-registration is enabled
	if !GetAutoRegisterConfig(app) {
		return nil, apis.NewUnauthorizedError("User not found", nil)
	}

	// Generate a default nickname based on pubkey
	nickname := "User_" + pubkeyHex[len(pubkeyHex)-8:] // Use last 8 chars of pubkey

	// Get current site name
	siteName := GetCurrentUserSite(app)

	// Create user record
	collection, err := app.FindCollectionByNameOrId("chat_users")
	if err != nil {
		return nil, apis.NewInternalServerError("Failed to find chat_users collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("nickname", nickname)
	record.Set("pubkey", pubkeyHex)
	record.Set("site_host", siteName)
	record.Set("is_admin", false)
	record.Set("private_message_policy", "anyone") // Default to allow messages from anyone

	if err := app.Save(record); err != nil {
		return nil, apis.NewInternalServerError("Failed to create auto-registered user", err)
	}

	// Grant default channel permissions
	if err := GrantDefaultChannelPermissions(app, pubkeyHex, siteName); err != nil {
		log.Printf("[Auth] Warning: Failed to grant default channel permissions for auto-registered user: %v", err)
	}

	log.Printf("[Auth] Auto-registered new user: %s (site: %s, pubkey: %s)", nickname, siteName, pubkeyHex[:16]+"...")

	return record, nil
}
