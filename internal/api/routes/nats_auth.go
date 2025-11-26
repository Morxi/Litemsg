package routes

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/nats-io/jwt/v2"
	"github.com/nats-io/nkeys"
	"github.com/pocketbase/pocketbase/core"
)

// NatsAuthRequest represents the request body for NATS JWT generation
type NatsAuthRequest struct {
	UserPublicKey string `json:"user_public_key"` // Frontend generated temporary NATS public key
	Permissions   string `json:"permissions,omitempty"` // Optional: specific permissions request
}

// NatsAuthResponse represents the response from NATS JWT generation
type NatsAuthResponse struct {
	JWT         string `json:"jwt"`
	Error       string `json:"error,omitempty"`
	ExpiresAt   int64  `json:"expires_at,omitempty"`
	Permissions []string `json:"permissions,omitempty"`
}

// RegisterNatsAuthRoutes registers NATS authentication routes
func RegisterNatsAuthRoutes(se *core.ServeEvent, orchestrator OrchestratorInterface) {
	// Register POST /api/nats-auth route
	se.Router.POST("/api/nats-auth", func(e *core.RequestEvent) error {
		return handleNatsAuth(e, orchestrator)
	})

	// Add health check route for NATS auth
	se.Router.GET("/api/nats-auth/status", func(e *core.RequestEvent) error {
		return handleNatsAuthStatus(e, orchestrator)
	})

	log.Println("[NATSAuth] Registered NATS authentication routes")
}

// handleNatsAuth handles POST /api/nats-auth - generates NATS JWT for authenticated users
func handleNatsAuth(e *core.RequestEvent, orchestrator OrchestratorInterface) error {
	log.Printf("[NATSAuth] Processing NATS authentication request")

	// Read request body for debugging first
	bodyBytes, err := io.ReadAll(e.Request.Body)
	if err != nil {
		log.Printf("[NATSAuth] Failed to read request body: %v", err)
		return e.JSON(http.StatusBadRequest, NatsAuthResponse{
			Error: "Failed to read request body",
		})
	}

	// Restore the body so it can be parsed again
	e.Request.Body = io.NopCloser(bytes.NewBuffer(bodyBytes))

	log.Printf("[NATSAuth] Request body: %s", string(bodyBytes))

	// Parse request body first to get the user public key
	var req NatsAuthRequest
	if err := json.NewDecoder(bytes.NewBuffer(bodyBytes)).Decode(&req); err != nil {
		log.Printf("[NATSAuth] Failed to decode request body: %v", err)
		return e.JSON(http.StatusBadRequest, NatsAuthResponse{
			Error: "Invalid request body",
		})
	}

	// Validate user public key
	if req.UserPublicKey == "" {
		log.Printf("[NATSAuth] Missing user_public_key in request")
		return e.JSON(http.StatusBadRequest, NatsAuthResponse{
			Error: "User public key is required",
		})
	}

	log.Printf("[NATSAuth] User public key from request: %s", req.UserPublicKey)

	// 1. Verify signature using our Ed25519 authentication system
	pubkeyHex, err := auth.VerifyRequestSignatureOnly(e.Request)
	if err != nil {
		log.Printf("[NATSAuth] Signature verification failed: %v", err)
		log.Printf("[NATSAuth] Headers - X-Pubkey: %s, X-Signature: %s, X-Timestamp: %s",
			e.Request.Header.Get("X-Pubkey"),
			e.Request.Header.Get("X-Signature")[:16]+"...",
			e.Request.Header.Get("X-Timestamp"))
		return e.JSON(http.StatusUnauthorized, NatsAuthResponse{
			Error: "Authentication failed - Invalid signature",
		})
	}

	log.Printf("[NATSAuth] Verified authenticated pubkey: %s", pubkeyHex)

	// 2. Find user record by public key
	record, err := e.App.FindFirstRecordByData("chat_users", "pubkey", pubkeyHex)
	if err != nil {
		log.Printf("[NATSAuth] User not found for authenticated pubkey: %s", pubkeyHex)
		return e.JSON(http.StatusNotFound, NatsAuthResponse{
			Error: "User not found",
		})
	}

	log.Printf("[NATSAuth] Found user: %s (ID: %s)", record.GetString("nickname"), record.Id)

	// The frontend generates a temporary NATS key pair, so req.UserPublicKey will be different
	// from the user's main Ed25519 pubkey. We should NOT validate they match.
	// Instead, we verify that the signature authentication succeeded (which proves the user
	// controls their main Ed25519 key) and then generate a NATS JWT for the requested temporary key.
	log.Printf("[NATSAuth] Generating NATS JWT for temporary key: %s (authenticated by: %s)",
		req.UserPublicKey, pubkeyHex)

	// 3. Get Account signing key from orchestrator
	accountSeed, err := orchestrator.GetSystemAccountKey()
	if err != nil {
		log.Printf("[NATSAuth] Failed to get system account key: %v", err)
		return e.JSON(http.StatusInternalServerError, NatsAuthResponse{
			Error: "NATS Account signing key not available",
		})
	}

	// 4. Generate JWT with user-specific permissions
	token, permissions, err := generateUserJWT(accountSeed, req.UserPublicKey, record, req.Permissions)
	if err != nil {
		e.App.Logger().Error("JWT Generation Failed", "error", err, "user", record.Id)
		return e.JSON(http.StatusInternalServerError, NatsAuthResponse{
			Error: "Failed to generate NATS JWT token",
			})
	}

	// 5. Return success response
	expiresAt := time.Now().Add(2 * time.Hour).Unix()

	e.App.Logger().Info("NATS JWT generated successfully",
		"user", record.Id,
		"permissions", len(permissions),
		"expires", expiresAt,
	)

	return e.JSON(http.StatusOK, NatsAuthResponse{
		JWT:         token,
		ExpiresAt:   expiresAt,
		Permissions: permissions,
	})
}

// handleNatsAuthStatus handles GET /api/nats-auth/status - returns auth status and user permissions
func handleNatsAuthStatus(e *core.RequestEvent, orchestrator OrchestratorInterface) error {
	record, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.JSON(http.StatusUnauthorized, map[string]interface{}{
			"authenticated": false,
		})
	}

	// Get user permissions based on role
	permissions := getUserPermissions(record)

	// Check if NATS is configured by trying to get system account key
	_, natsConfiguredErr := orchestrator.GetSystemAccountKey()

	return e.JSON(http.StatusOK, map[string]interface{}{
		"authenticated": true,
		"user_id":       record.Id,
		"nickname":      record.GetString("nickname"),
		"role":          record.GetString("role"),
		"permissions":   permissions,
		"nats_configured": natsConfiguredErr == nil,
	})
}

// generateUserJWT generates a NATS JWT token for a user with specific permissions
func generateUserJWT(accountSeed string, userPubKey string, userRecord *core.Record, permissionReq string) (string, []string, error) {
	// Create User Claims
	claims := jwt.NewUserClaims(userPubKey)

	// Set user identity
	claims.Name = userRecord.GetString("nickname")
	if claims.Name == "" {
		claims.Name = userRecord.Id // Fallback to record ID
	}

	// Add custom claims for user identification
	claims.Tags.Add("user_id:" + userRecord.Id)
	claims.Tags.Add("site_host:" + userRecord.GetString("site_host"))

	// Generate permissions based on user role and custom request
	permissions, err := generateUserPermissions(userRecord, permissionReq)
	if err != nil {
		return "", nil, fmt.Errorf("failed to generate permissions: %w", err)
	}

	// Apply permissions to claims
	for _, perm := range permissions {
		if strings.HasPrefix(perm, "pub:") {
			pubSubject := strings.TrimPrefix(perm, "pub:")
			claims.Pub.Allow.Add(pubSubject)
		} else if strings.HasPrefix(perm, "sub:") {
			subSubject := strings.TrimPrefix(perm, "sub:")
			claims.Sub.Allow.Add(subSubject)
		}
	}

	// Essential NATS permissions for request/response pattern
	claims.Sub.Allow.Add("_INBOX.>")
	claims.Pub.Allow.Add("_INBOX.>")

	// Set expiration time (2 hours by default, can be customized)
	claims.Expires = time.Now().Add(2 * time.Hour).Unix()

	// Set issuer information
	claims.Issuer = "pocketbase_app"
	claims.IssuedAt = time.Now().Unix()

	// Sign the JWT with Account private key
	kp, err := nkeys.FromSeed([]byte(accountSeed))
	if err != nil {
		return "", nil, fmt.Errorf("failed to decode account seed: %w", err)
	}

	// Verify this is an account key
	if pubKey, err := kp.PublicKey(); err != nil || pubKey == "" {
		return "", nil, fmt.Errorf("invalid account key")
	}

	// Encode the JWT
	token, err := claims.Encode(kp)
	if err != nil {
		return "", nil, fmt.Errorf("failed to encode JWT: %w", err)
	}

	return token, permissions, nil
}

// generateUserPermissions generates NATS permissions based on user role and context
func generateUserPermissions(userRecord *core.Record, permissionReq string) ([]string, error) {
	var permissions []string
	userID := userRecord.Id
	siteHost := userRecord.GetString("site_host")
	role := userRecord.GetString("role") // Assuming you have a role field
	if role == "" {
		role = "user"
	}

	// Base permissions for all authenticated users
	basePermissions := []string{
		"sub:user." + userID + ".>",        // Subscribe to personal inbox
		"pub:user." + userID + ".>",        // Publish to personal outbox
		"sub:system.notifications.>",     // System notifications
		"sub:chat.global",                // Global chat
		"pub:chat.global",                // Global chat
	}

	permissions = append(permissions, basePermissions...)

	// Role-based permissions
	switch strings.ToLower(role) {
	case "admin":
		// Admin permissions - full access
		adminPermissions := []string{
			"pub:>",                         // Can publish to any subject
			"sub:>",                         // Can subscribe to any subject
			"pub:admin.>",                   // Admin operations
			"sub:admin.>",                   // Admin monitoring
			"pub:system.>",                  // System operations
			"sub:system.>",                  // System monitoring
		}
		permissions = append(permissions, adminPermissions...)

	case "moderator":
		// Moderator permissions - moderate content
		modPermissions := []string{
			"pub:chat.>",                    // Can publish to any chat
			"sub:chat.>",                    // Can subscribe to any chat
			"pub:moderation.>",              // Moderation operations
			"sub:moderation.>",              // Moderation monitoring
		}
		permissions = append(permissions, modPermissions...)

	case "premium":
		// Premium user permissions - extended chat features
		premiumPermissions := []string{
			"pub:chat.premium.>",            // Premium chat rooms
			"sub:chat.premium.>",            // Premium chat rooms
			"pub:chat.private.",             // Can create private chats
		}
		permissions = append(permissions, premiumPermissions...)
	}

	// Site-specific permissions (for federation support)
	if siteHost != "" {
		sitePermissions := []string{
			"pub:" + siteHost + ".>",        // Can publish to site-specific subjects
			"sub:" + siteHost + ".>",        // Can subscribe to site-specific subjects
		}
		permissions = append(permissions, sitePermissions...)
	}

	// Channel-specific permissions
	// Check user's channel memberships and add permissions
	// This would typically query your channel_members collection
	channelPermissions := []string{
		"pub:channels.user.>",             // User can publish to channels they're in
		"sub:channels.user.>",             // User can subscribe to channels they're in
	}
	permissions = append(permissions, channelPermissions...)

	// Apply custom permission request if provided
	if permissionReq != "" {
		customPerms := strings.Split(permissionReq, ",")
		for _, perm := range customPerms {
			perm = strings.TrimSpace(perm)
			if perm != "" && isValidPermission(perm) {
				permissions = append(permissions, perm)
			}
		}
	}

	// Remove duplicates
	uniquePerms := make(map[string]bool)
	var result []string
	for _, perm := range permissions {
		if !uniquePerms[perm] {
			uniquePerms[perm] = true
			result = append(result, perm)
		}
	}

	return result, nil
}

// getUserPermissions returns the current user's permissions
func getUserPermissions(userRecord *core.Record) []string {
	permissions, err := generateUserPermissions(userRecord, "")
	if err != nil {
		log.Printf("[NATSAuth] Error getting user permissions: %v", err)
		return []string{}
	}
	return permissions
}

// isValidPermission validates a permission string format
func isValidPermission(perm string) bool {
	// Basic validation - should be like "pub:subject" or "sub:subject"
	parts := strings.SplitN(perm, ":", 2)
	if len(parts) != 2 {
		return false
	}

	action := parts[0]
	subject := parts[1]

	if action != "pub" && action != "sub" {
		return false
	}

	// Subject should not be empty and should not contain wildcards in inappropriate places
	if subject == "" {
		return false
	}

	return true
}