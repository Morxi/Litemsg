package routes

import (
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
