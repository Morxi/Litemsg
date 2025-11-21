package routes

import (
	"log"
	"net/http"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/pocketbase/pocketbase/core"
)

// @title NiteChat API
// @version 1.0
// @description A lightweight messaging application with ed25519 signature authentication
// @termsOfService http://swagger.io/terms/

// @contact.name API Support
// @contact.email support@litmsg.com

// @license.name MIT
// @license.url https://opensource.org/licenses/MIT

// @host localhost:8090
// @BasePath /

// @securityDefinitions.apikey ApiKeyAuth
// @in header
// @name X-Pubkey
// @name X-Signature
// @name X-Timestamp

func RegisterAuthRoutes(se *core.ServeEvent) {
	// Anonymous registration endpoint
	se.Router.POST("/api/auth/register", auth.Register)
	// Register an existing user (claim homeland)
	se.Router.POST("/api/auth/register/homeland", auth.RegisterExistingUser)

	// Get current user info
	se.Router.GET("/api/auth/me", func(e *core.RequestEvent) error {
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		return auth.GetUserInfo(e)
	})

	// Update nickname
	se.Router.PATCH("/api/auth/nickname", func(e *core.RequestEvent) error {
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		return auth.UpdateNickname(e)
	})

	// Update avatar
	se.Router.PATCH("/api/auth/avatar", func(e *core.RequestEvent) error {
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		return auth.UpdateAvatar(e)
	})

	// Public user info endpoint - get user by pubkey (no auth required)
	se.Router.GET("/api/users/{pubkey}", GetUserByPubkey)

	// User discovery and import endpoint - handles user not found scenarios
	se.Router.POST("/api/users/{pubkey}/discover", DiscoverUser)

	// Public site configuration endpoint
	se.Router.GET("/api/config/site", GetSiteConfig)
}

// GetUserByPubkey returns public user information by pubkey
// @Summary Get public user information
// @Description Get public user information by ed25519 public key (no authentication required)
// @Tags auth
// @Accept json
// @Produce json
// @Param pubkey path string true "User's ed25519 public key"
// @Success 200 {object} dto.PublicUserInfoResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Router /api/users/{pubkey} [get]
func GetUserByPubkey(e *core.RequestEvent) error {
	pubkey := e.Request.PathValue("pubkey")
	if pubkey == "" {
		return e.BadRequestError("Pubkey is required", nil)
	}

	// Find user by pubkey
	users, err := e.App.FindRecordsByFilter(
		"chat_users",
		"pubkey = {:pubkey}",
		"",
		1,
		0,
		map[string]interface{}{"pubkey": pubkey},
	)
	if err != nil || len(users) == 0 {
		return e.NotFoundError("User not found", err)
	}

	user := users[0]

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":        user.Id,
		"nickname":  user.GetString("nickname"),
		"pubkey":    user.GetString("pubkey"),
		"site_host": user.GetString("site_host"),
		"is_admin":  user.GetBool("is_admin"),
		"avatar":    user.GetString("avatar"),
		"created":   user.GetDateTime("created").Time(),
	})
}

// GetSiteConfig returns public site configuration
// @Summary Get site configuration
// @Description Get public site configuration including site name (no authentication required)
// @Tags config
// @Accept json
// @Produce json
// @Success 200 {object} dto.SiteConfigResponse
// @Router /api/config/site [get]
func GetSiteConfig(e *core.RequestEvent) error {
	// Get site name from app_config
	siteConfig, err := e.App.FindFirstRecordByData("app_config", "key", "site_name")
	siteName := "litmsg.local" // Default fallback
	if err == nil && siteConfig != nil {
		siteName = siteConfig.GetString("value")
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"site_name": siteName,
	})
}

// DiscoverUserRequest represents the user discovery request body
type DiscoverUserRequest struct {
	Nickname  string `json:"nickname,omitempty"`
	SiteHost  string `json:"site_host,omitempty"`  // Optional: the user's known homeland
	Avatar    string `json:"avatar,omitempty"`     // Optional: avatar URL
}

// DiscoverUser handles user discovery and import from federation
// @Summary Discover and import user
// @Description Attempts to discover a user by their public key and import them from their homeland if not found locally
// @Tags auth
// @Accept json
// @Produce json
// @Param pubkey path string true "User's ed25519 public key"
// @Param body body DiscoverUserRequest false "Discovery request with optional metadata"
// @Success 200 {object} dto.PublicUserInfoResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Router /api/users/{pubkey}/discover [post]
func DiscoverUser(e *core.RequestEvent) error {
	pubkey := e.Request.PathValue("pubkey")
	if pubkey == "" {
		return e.BadRequestError("Pubkey is required", nil)
	}

	var req DiscoverUserRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	// First try to find the user locally
	users, err := e.App.FindRecordsByFilter(
		"chat_users",
		"pubkey = {:pubkey}",
		"",
		1,
		0,
		map[string]interface{}{"pubkey": pubkey},
	)
	if err != nil {
		return e.InternalServerError("Failed to query users", err)
	}

	// If user exists locally, return their info
	if len(users) > 0 {
		user := users[0]
		return e.JSON(http.StatusOK, map[string]interface{}{
			"id":        user.Id,
			"nickname":  user.GetString("nickname"),
			"pubkey":    user.GetString("pubkey"),
			"site_host": user.GetString("site_host"),
			"is_admin":  user.GetBool("is_admin"),
			"avatar":    user.GetString("avatar"),
			"created":   user.GetDateTime("created").Time(),
			"status":    "found",
		})
	}

	// User not found locally, attempt to import/register
	currentSiteName := auth.GetCurrentUserSite(e.App)
	targetSiteHost := req.SiteHost

	// If no site host provided, assume current server is their homeland
	if targetSiteHost == "" {
		targetSiteHost = currentSiteName
	}

	// If the user's homeland is the current site, register them locally
	if targetSiteHost == currentSiteName {
		return registerUserAsHomeland(e, pubkey, req.Nickname, req.Avatar, currentSiteName)
	}

	// TODO: For now, we'll create a basic user record for foreign users
	// In a full federation implementation, we would fetch their data from their homeland
	return createForeignUserRecord(e, pubkey, req.Nickname, req.Avatar, targetSiteHost)
}

// registerUserAsHomeland registers a user whose homeland is the current server
func registerUserAsHomeland(e *core.RequestEvent, pubkey, nickname, avatar, siteHost string) error {
	// Generate default nickname if not provided
	if nickname == "" {
		nickname = "user_" + pubkey[:8]
	}

	// Create user record
	collection, err := e.App.FindCollectionByNameOrId("chat_users")
	if err != nil {
		return e.InternalServerError("Failed to find chat_users collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("nickname", nickname)
	record.Set("pubkey", pubkey)
	record.Set("site_host", siteHost)
	record.Set("is_admin", false)
	record.Set("avatar", avatar)

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to create user record", err)
	}

	// Grant default channel permissions
	if err := auth.GrantDefaultChannelPermissions(e.App, pubkey, siteHost); err != nil {
		log.Printf("[Auth] Warning: Failed to grant default channel permissions for discovered user: %v", err)
	}

	log.Printf("[Auth] Discovered user registered on homeland: %s (site: %s, pubkey: %s)", nickname, siteHost, pubkey[:16]+"...")

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":        record.Id,
		"nickname":  nickname,
		"pubkey":    pubkey,
		"site_host": siteHost,
		"is_admin":  false,
		"avatar":    avatar,
		"created":   record.GetDateTime("created").Time(),
		"status":    "registered_homeland",
	})
}

// createForeignUserRecord creates a basic record for a user from another homeland
func createForeignUserRecord(e *core.RequestEvent, pubkey, nickname, avatar, siteHost string) error {
	// For foreign users, we need at least a nickname
	if nickname == "" {
		// Generate a nickname from pubkey if not provided
		nickname = "user_" + pubkey[:8]
	}

	// Create user record
	collection, err := e.App.FindCollectionByNameOrId("chat_users")
	if err != nil {
		return e.InternalServerError("Failed to find chat_users collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("nickname", nickname)
	record.Set("pubkey", pubkey)
	record.Set("site_host", siteHost)
	record.Set("is_admin", false)
	record.Set("avatar", avatar)

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to create foreign user record", err)
	}

	// Grant read permissions to public channels for foreign users
	if err := auth.GrantDefaultChannelPermissions(e.App, pubkey, siteHost); err != nil {
		log.Printf("[Auth] Warning: Failed to grant default channel permissions for foreign user: %v", err)
	}

	log.Printf("[Auth] Foreign user record created: %s (homeland: %s, pubkey: %s)", nickname, siteHost, pubkey[:16]+"...")

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":        record.Id,
		"nickname":  nickname,
		"pubkey":    pubkey,
		"site_host": siteHost,
		"is_admin":  false,
		"avatar":    avatar,
		"created":   record.GetDateTime("created").Time(),
		"status":    "imported_foreign",
	})
}
