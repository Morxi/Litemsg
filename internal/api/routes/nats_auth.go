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
	// Note: Permissions field removed - permissions will be assigned by backend based on user roles and memberships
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

	// 4. Generate JWT with user-specific permissions (backend-driven)
	token, permissions, err := generateUserJWT(accountSeed, req.UserPublicKey, record, e.App)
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
	permissions := getUserPermissions(record, e.App)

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

// generateUserJWT generates a NATS JWT token for a user with backend-assigned permissions
func generateUserJWT(accountSeed string, userPubKey string, userRecord *core.Record, app core.App) (string, []string, error) {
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

	// Generate permissions based on user's channels and roles (backend-driven)
	permissions, err := generateUserPermissions(userRecord, app)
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

// generateUserPermissions generates NATS permissions based on user's memberships and roles
func generateUserPermissions(userRecord *core.Record, app core.App) ([]string, error) {
	var permissions []string
	userID := userRecord.Id
	role := userRecord.GetString("role")
	if role == "" {
		role = "user"
	}

	log.Printf("[NATSAuth] Generating permissions for user %s (role: %s)", userID, role)

	// Admin has full access - no restrictions
	if strings.ToLower(role) == "admin" {
		adminPermissions := []string{
			"pub:>", // Full publish access
			"sub:>", // Full subscribe access
		}
		log.Printf("[NATSAuth] Admin user %s granted full access", userID)
		return adminPermissions, nil
	}

	// === PERSONAL SERVICES (user-specific with user ID) ===
	personalPermissions := []string{
		"sub:personal." + userID + ".>",       // All personal services
		"pub:personal." + userID + ".>",       // All personal services
	}

	// === PUBLIC CHANNELS (all users can subscribe, members can publish) ===
	publicPermissions := []string{
		"sub:public-channel.>",                // Subscribe to all public channels
	}

	permissions = append(permissions, personalPermissions...)
	permissions = append(permissions, publicPermissions...)

	// === SYSTEM SERVICES (read-only access) ===
	systemPermissions := []string{
		"sub:system.channel-events",           // Channel events (read-only)
		"sub:system.user-events",              // User status events (read-only)
		"sub:system.broadcast",                // System broadcasts (read-only)
	}
	permissions = append(permissions, systemPermissions...)

	// === TEMPORARY CHANNELS (user's own temp channels) ===
	tempPermissions := []string{
		"sub:temp." + userID + ".>",           // User's temp channels
		"pub:temp." + userID + ".>",           // User's temp channels
	}
	permissions = append(permissions, tempPermissions...)

	// === CONVERSATION ACCESS (based on conversation participation) ===
	conversations, err := app.FindRecordsByFilter(
		"conversations",
		"(user1 = {:userId} || user2 = {:userId}) && active = true",
		"",
		0, 0,
		map[string]interface{}{"userId": userID},
	)
	if err != nil {
		log.Printf("[NATSAuth] Error fetching conversations for user %s: %v", userID, err)
	} else {
		log.Printf("[NATSAuth] Found %d conversations for user %s", len(conversations), userID)
		for _, conv := range conversations {
			convId := conv.Id
			permissions = append(permissions, "sub:conversation."+convId)
			permissions = append(permissions, "pub:conversation."+convId)
		}
	}

	// === PUBLISH PERMISSIONS FOR PUBLIC CHANNELS (based on membership) ===
	channelMembers, err := app.FindRecordsByFilter(
		"channel_members",
		"user = {:userId}",
		"",
		0, 0,
		map[string]interface{}{"userId": userID},
	)
	if err != nil {
		log.Printf("[NATSAuth] Error fetching channel memberships for user %s: %v", userID, err)
	} else {
		log.Printf("[NATSAuth] Found %d channel memberships for user %s", len(channelMembers), userID)

		for _, member := range channelMembers {
			channelId := member.GetString("channel")
			memberRole := member.GetString("role")
			if memberRole == "" {
				memberRole = "member"
			}

			// Get channel details to determine publish permissions
			channel, err := app.FindRecordById("channels", channelId)
			if err != nil {
				log.Printf("[NATSAuth] Error fetching channel %s: %v", channelId, err)
				continue
			}

			channelName := channel.GetString("name")
			if channelName == "" {
				channelName = channelId
			}

			// Check if user can publish to this channel
			canPublish := false
			allowedSenders := channel.GetString("allowed_senders")
			if allowedSenders == "" {
				allowedSenders = "all"
			}

			// Determine publishing permissions
			switch allowedSenders {
			case "all":
				canPublish = true
			case "members":
				canPublish = true // Already verified as member
			case "admins", "owners":
				canPublish = memberRole == "admin" || memberRole == "owner"
			}

			// Special handling for private channels
			if channel.GetBool("is_private") {
				// Private channels use conversation namespace
				permissions = append(permissions, "sub:conversation."+channelId)
				if canPublish {
					permissions = append(permissions, "pub:conversation."+channelId)
				}
			} else {
				// Public channels use public-channel namespace
				if canPublish {
					permissions = append(permissions, "pub:public-channel."+channelName)
				}
			}

			log.Printf("[NATSAuth] Channel %s (%s): role=%s, canPublish=%v",
				channelName, channelId, memberRole, canPublish)
		}
	}

	// === ESSENTIAL NATS COMMUNICATION ===
	permissions = append(permissions, "sub:_INBOX.>")
	permissions = append(permissions, "pub:_INBOX.>")

	// Remove duplicates and return
	uniquePerms := make(map[string]bool)
	var result []string
	for _, perm := range permissions {
		if !uniquePerms[perm] {
			uniquePerms[perm] = true
			result = append(result, perm)
		}
	}

	log.Printf("[NATSAuth] Generated %d unique permissions for user %s", len(result), userID)
	return result, nil
}

// getUserPermissions returns the current user's permissions
func getUserPermissions(userRecord *core.Record, app core.App) []string {
	permissions, err := generateUserPermissions(userRecord, app)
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