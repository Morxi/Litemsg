package routes

import (
	"net/http"

	"github.com/pocketbase/pocketbase/core"
)

// RegisterUserPermissionRoutes registers user permission management routes
func RegisterUserPermissionRoutes(se *core.ServeEvent) {
	// Get user's channel permissions
	se.Router.GET("/api/users/{pubkey}/permissions", func(e *core.RequestEvent) error {
		pubkey := e.Request.PathValue("pubkey")
		if pubkey == "" {
			return e.BadRequestError("Pubkey is required", nil)
		}

		// Get user permissions
		permissions, err := e.App.FindRecordsByFilter(
			"user_channel_permissions",
			"pubkey = {:pubkey}",
			"",
			-1, 0,
			map[string]interface{}{"pubkey": pubkey},
		)
		if err != nil {
			return e.InternalServerError("Failed to fetch permissions", err)
		}

		var result []map[string]interface{}
		for _, perm := range permissions {
			// Get channel info
			channel, err := e.App.FindFirstRecordByData("channels", "id", perm.GetString("channel_id"))
			if err != nil {
				continue // Skip if channel not found
			}

			result = append(result, map[string]interface{}{
				"channel_id":   perm.GetString("channel_id"),
				"channel_name": channel.GetString("name"),
				"permission":   perm.GetString("permission"),
				"site_host":    perm.GetString("site_host"),
				"created":      perm.GetDateTime("created").Time(),
			})
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"permissions": result,
			"total":       len(result),
		})
	})

	// Grant permission to user
	se.Router.POST("/api/users/permissions", func(e *core.RequestEvent) error {
		var req struct {
			Pubkey     string `json:"pubkey"`
			ChannelID  string `json:"channel_id"`
			Permission string `json:"permission"` // "read", "write", "admin"
			SiteHost   string `json:"site_host"`
		}

		if err := e.BindBody(&req); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if req.Pubkey == "" || req.ChannelID == "" || req.Permission == "" || req.SiteHost == "" {
			return e.BadRequestError("All fields are required", nil)
		}

		// Validate permission
		validPerms := map[string]bool{
			"read":  true,
			"write": true,
			"admin": true,
		}
		if !validPerms[req.Permission] {
			return e.BadRequestError("Invalid permission. Must be read, write, or admin", nil)
		}

		// Check if user exists
		users, err := e.App.FindRecordsByFilter("chat_users", "pubkey = {:pubkey}", "", 1, 0, map[string]interface{}{"pubkey": req.Pubkey})
		if err != nil || len(users) == 0 {
			return e.NotFoundError("User not found", err)
		}

		// Check if channel exists
		channel, err := e.App.FindFirstRecordByData("channels", "id", req.ChannelID)
		if err != nil {
			return e.NotFoundError("Channel not found", err)
		}

		// Create or update permission
		permCollection, err := e.App.FindCollectionByNameOrId("user_channel_permissions")
		if err != nil {
			return e.InternalServerError("Failed to find permissions collection", err)
		}

		// Check if permission already exists
		existingPerm, err := e.App.FindFirstRecordByData(
			"user_channel_permissions",
			"pubkey && channel_id",
			req.Pubkey+"&&"+req.ChannelID,
		)

		if err == nil && existingPerm != nil {
			// Update existing permission
			existingPerm.Set("permission", req.Permission)
			existingPerm.Set("site_host", req.SiteHost)
			if err := e.App.Save(existingPerm); err != nil {
				return e.InternalServerError("Failed to update permission", err)
			}
		} else {
			// Create new permission
			permRecord := core.NewRecord(permCollection)
			permRecord.Set("pubkey", req.Pubkey)
			permRecord.Set("site_host", req.SiteHost)
			permRecord.Set("channel_id", req.ChannelID)
			permRecord.Set("permission", req.Permission)

			if err := e.App.Save(permRecord); err != nil {
				return e.InternalServerError("Failed to create permission", err)
			}
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"message": "Permission granted successfully",
			"pubkey":  req.Pubkey,
			"channel": channel.GetString("name"),
		})
	})

	// Revoke permission from user
	se.Router.DELETE("/api/users/permissions", func(e *core.RequestEvent) error {
		var req struct {
			Pubkey    string `json:"pubkey"`
			ChannelID string `json:"channel_id"`
		}

		if err := e.BindBody(&req); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if req.Pubkey == "" || req.ChannelID == "" {
			return e.BadRequestError("Pubkey and channel_id are required", nil)
		}

		// Find and delete permission
		perm, err := e.App.FindFirstRecordByData(
			"user_channel_permissions",
			"pubkey && channel_id",
			req.Pubkey+"&&"+req.ChannelID,
		)
		if err != nil {
			return e.NotFoundError("Permission not found", err)
		}

		if err := e.App.Delete(perm); err != nil {
			return e.InternalServerError("Failed to delete permission", err)
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"message": "Permission revoked successfully",
		})
	})

	// Check user permission for specific channel
	se.Router.GET("/api/users/{pubkey}/permissions/{channelId}", func(e *core.RequestEvent) error {
		pubkey := e.Request.PathValue("pubkey")
		channelId := e.Request.PathValue("channelId")

		if pubkey == "" || channelId == "" {
			return e.BadRequestError("Pubkey and channel ID are required", nil)
		}

		// Find permission
		perm, err := e.App.FindFirstRecordByData(
			"user_channel_permissions",
			"pubkey && channel_id",
			pubkey+"&&"+channelId,
		)
		if err != nil {
			return e.JSON(http.StatusOK, map[string]interface{}{
				"has_permission": false,
				"permission":     nil,
			})
		}

		// Get channel info
		channel, err := e.App.FindFirstRecordByData("channels", "id", channelId)
		if err != nil {
			return e.NotFoundError("Channel not found", err)
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"has_permission": true,
			"permission": map[string]interface{}{
				"channel_id":   perm.GetString("channel_id"),
				"channel_name": channel.GetString("name"),
				"permission":   perm.GetString("permission"),
				"site_host":    perm.GetString("site_host"),
				"created":      perm.GetDateTime("created").Time(),
			},
		})
	})
}