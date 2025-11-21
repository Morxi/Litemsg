package routes

import (
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/pocketbase/dbx"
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

	// User search endpoint - search users by nickname (local only for now)
	se.Router.GET("/api/users/search", SearchUsers)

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
// @Success 200 {object} map[string]interface{}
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
		return e.InternalServerError("Failed to create user record", err)
	}

	// Grant default channel permissions
	if err := auth.GrantDefaultChannelPermissions(e.App, pubkey, siteHost); err != nil {
		log.Printf("[Auth] Warning: Failed to grant default channel permissions for discovered user: %v", err)
	}

	// Create Saved Messages channel for the user
	if err := createSavedMessagesChannel(e.App, record.Id, nickname); err != nil {
		log.Printf("[Auth] Warning: Failed to create Saved Messages channel for user %s: %v", nickname, err)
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

// SearchUsersResponse represents the response for user search
type SearchUsersResponse struct {
	Users      []UserSearchResult `json:"users"`
	Total      int                `json:"total"`
	Pagination Pagination         `json:"pagination,omitempty"`
}

// UserSearchResult represents simplified user information for search results
type UserSearchResult struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	Pubkey   string `json:"pubkey"`
	Avatar   string `json:"avatar,omitempty"`
	IsAdmin  bool   `json:"is_admin"`
}

// Pagination represents pagination information
type Pagination struct {
	Page       int `json:"page"`
	PerPage    int `json:"per_page"`
	TotalPages int `json:"total_pages"`
}

// SearchUsers searches for local users by nickname
// @Summary Search users by nickname
// @Description Search for local users by nickname (case-insensitive partial match)
// @Tags users
// @Accept json
// @Produce json
// @Param q query string true "Search query (nickname)"
// @Param page query int false "Page number (default: 1)" default(1)
// @Param per_page query int false "Results per page (default: 10, max: 50)" default(10)
// @Success 200 {object} SearchUsersResponse
// @Failure 400 {object} dto.ErrorResponse
// @Router /api/users/search [get]
func SearchUsers(e *core.RequestEvent) error {
	// Get search parameters
	query := e.Request.URL.Query().Get("q")
	if query == "" {
		return e.BadRequestError("Search query parameter 'q' is required", nil)
	}

	// Pagination parameters
	page := 1
	perPage := 10
	if pageStr := e.Request.URL.Query().Get("page"); pageStr != "" {
		if p, err := strconv.Atoi(pageStr); err == nil && p > 0 {
			page = p
		}
	}
	if perPageStr := e.Request.URL.Query().Get("per_page"); perPageStr != "" {
		if p, err := strconv.Atoi(perPageStr); err == nil && p > 0 && p <= 50 {
			perPage = p
		}
	}

	// Search local users by nickname (case-insensitive)
	// For now, we only search local users (foreign users with site_host != current site)
	siteHost := os.Getenv("SITE_HOST")
	if siteHost == "" {
		siteHost = "litmsg.local" // Default fallback
	}

	// Build the search query
	searchPattern := "%" + query + "%"

	// For debugging, let's try a simpler approach first
	log.Printf("Searching for users with pattern: %s, siteHost: %s", searchPattern, siteHost)

	// First, try to get all chat_users to see if collection exists
	allRecords, err := e.App.FindRecordsByFilter("chat_users", "", "-created", 5, 0)
	if err != nil {
		log.Printf("Failed to access chat_users collection: %v", err)
		return e.InternalServerError("Failed to access chat_users collection", err)
	}
	log.Printf("Total chat_users found: %d", len(allRecords))

	// Now do the actual search
	records, err := e.App.FindRecordsByFilter(
		"chat_users",
		"nickname ~ {:search}",
		"-created", // Order by creation date (newest first)
		50, // Limit to 50 for performance
		0,
		dbx.Params{
			"search": searchPattern,
		},
	)
	if err != nil {
		log.Printf("Failed to search users: %v", err)
		return e.InternalServerError("Failed to search users", err)
	}
	log.Printf("Search returned %d records", len(records))

	// FindRecordsByFilter returns []core.Record (value type), not []*core.Record (pointer type)
	// So we need to work with the actual value type

	// Get total count
	totalCount := int64(len(records))

	// Apply pagination
	totalCountInt := int(totalCount)
	startIndex := (page - 1) * perPage
	endIndex := startIndex + perPage

	if startIndex >= totalCountInt {
		// No records to return
		return e.JSON(http.StatusOK, SearchUsersResponse{
			Users:      []UserSearchResult{},
			Total:      0,
			Pagination: Pagination{
				Page:       page,
				PerPage:    perPage,
				TotalPages: 0,
			},
		})
	}

	if endIndex > totalCountInt {
		endIndex = totalCountInt
	}

	paginatedRecords := records[startIndex:endIndex]

	// Convert records to user info
	users := make([]UserSearchResult, 0, len(paginatedRecords))
	for _, record := range paginatedRecords {
		user := UserSearchResult{
			ID:       record.Id,
			Nickname: record.GetString("nickname"),
			Pubkey:   record.GetString("pubkey"),
			Avatar:   record.GetString("avatar"),
			IsAdmin:  record.GetBool("is_admin"),
		}
		users = append(users, user)
	}

	// Calculate pagination info
	totalPages := (totalCountInt + perPage - 1) / perPage
	pagination := Pagination{
		Page:       page,
		PerPage:    perPage,
		TotalPages: totalPages,
	}

	// Return search results
	return e.JSON(http.StatusOK, SearchUsersResponse{
		Users:      users,
		Total:      totalCountInt,
		Pagination: pagination,
	})
}

// createSavedMessagesChannel creates a saved messages channel for a user
func createSavedMessagesChannel(app core.App, userId, userNickname string) error {
	// Check if Saved Messages channel already exists for this user
	existingChannel, err := app.FindFirstRecordByData("channels", "created_by", userId)
	if err == nil && existingChannel != nil && existingChannel.GetString("type") == "owner" {
		log.Printf("[Auth] Saved Messages channel already exists for user %s", userNickname)
		return nil
	}

	// Create the Saved Messages channel
	collection, err := app.FindCollectionByNameOrId("channels")
	if err != nil {
		return err
	}

	channel := core.NewRecord(collection)
	channel.Set("name", "Saved Messages")
	channel.Set("description", "Your personal space for saving important messages")
	channel.Set("type", "owner") // New channel type for owner messages
	channel.Set("is_private", true)
	channel.Set("persist_messages", true)
	channel.Set("max_members", 1) // Only the user themselves
	channel.Set("created_by", userId)
	channel.Set("allow_guest_messages", false)
	channel.Set("allow_guest_uploads", false)

	if err := app.Save(channel); err != nil {
		return err
	}

	// Add the user as a member of their own Saved Messages channel
	membersCollection, err := app.FindCollectionByNameOrId("channel_members")
	if err != nil {
		return err
	}

	member := core.NewRecord(membersCollection)
	member.Set("user", userId)
	member.Set("channel", channel.Id)
	member.Set("role", "owner")

	if err := app.Save(member); err != nil {
		return err
	}

	log.Printf("[Auth] Created Saved Messages channel for user %s (channel: %s)", userNickname, channel.Id)
	return nil
}
