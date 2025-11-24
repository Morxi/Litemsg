package routes

import (
	"log"
	"net/http"
	"time"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/dbx"
)

func RegisterChannelRoutes(se *core.ServeEvent, natsManager *nats.Manager) {
	// Public channel listing for NATS connections and guest browsing
	// Returns only basic channel info needed for NATS subscriptions
	se.Router.GET("/api/channels", func(e *core.RequestEvent) error {
		return ListPublicChannels(e)
	})

	// All channel listing for admins (includes private channels)
	// Returns complete channel info for admin management
	se.Router.GET("/api/channels/all", func(e *core.RequestEvent) error {
		return ListAllChannels(e)
	})

	// Get channel details by ID
	se.Router.GET("/api/channels/{id}", func(e *core.RequestEvent) error {
		return GetChannelDetails(e)
	})

	// Create new channel (admin only)
	se.Router.POST("/api/channels", func(e *core.RequestEvent) error {
		return CreateChannel(e, natsManager)
	})

	// Update channel (admin only)
	se.Router.PATCH("/api/channels/{id}", func(e *core.RequestEvent) error {
		return UpdateChannel(e, natsManager, nil)
	})

	// Deactivate channel (admin only)
	se.Router.DELETE("/api/channels/{id}", func(e *core.RequestEvent) error {
		return DeactivateChannel(e, natsManager)
	})

	// Permanently delete channel (admin only)
	se.Router.DELETE("/api/channels/{id}/permanent", func(e *core.RequestEvent) error {
		return DeleteChannel(e, natsManager, nil)
	})
}

// ListPublicChannels returns basic info about active public channels for NATS connections
// @Summary List public channels
// @Description Get basic information about active public channels for NATS subscriptions and guest browsing
// @Tags channels
// @Accept json
// @Produce json
// @Success 200 {array} object "Array of public channel objects with basic info"
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels [get]
func ListPublicChannels(e *core.RequestEvent) error {
	// Only return active public channels with basic info needed for NATS
	// No authentication required - this is for NATS connection setup and guest browsing
	records, err := e.App.FindRecordsByFilter(
		"channels",
		"active = true && is_private = false && type = 'public'",
		"-created",
		0, 0,
		nil,
	)
	if err != nil {
		return e.InternalServerError("Failed to fetch public channels", err)
	}

	channels := make([]map[string]interface{}, 0, len(records))
	for _, record := range records {
		channels = append(channels, map[string]interface{}{
			"id":                    record.Id,
			"name":                  record.GetString("name"),
			"description":           record.GetString("description"),
			"type":                  record.GetString("type"),
			"persist_messages":      record.GetBool("persist_messages"),
			"allow_guest_messages":  record.GetBool("allow_guest_messages"),
			"allow_guest_uploads":   record.GetBool("allow_guest_uploads"),
			"message_count":         record.GetInt("message_count"),
			"created":               record.GetDateTime("created").Time(),
			"updated":               record.GetDateTime("updated").Time(),
		})
	}

	return e.JSON(http.StatusOK, channels)
}

// GetChannelDetails returns detailed information about a specific channel
// @Summary Get channel details
// @Description Get detailed information about a specific channel by ID
// @Tags channels
// @Accept json
// @Produce json
// @Param id path string true "Channel ID"
// @Success 200 {object} object "Channel details with permissions and configuration"
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels/{id} [get]
func GetChannelDetails(e *core.RequestEvent) error {
	channelId := e.Request.PathValue("id")
	if channelId == "" {
		return e.BadRequestError("Channel ID is required", nil)
	}

	// Find the channel
	channel, err := e.App.FindRecordById("channels", channelId)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	// Check if channel is active
	if !channel.GetBool("active") {
		return e.NotFoundError("Channel is not active", nil)
	}

	// Return channel details
	channelDetails := map[string]interface{}{
		"id":                    channel.Id,
		"name":                  channel.GetString("name"),
		"description":           channel.GetString("description"),
		"type":                  channel.GetString("type"),
		"is_private":            channel.GetBool("is_private"),
		"persist_messages":      channel.GetBool("persist_messages"),
		"allow_guest_messages":  channel.GetBool("allow_guest_messages"),
		"allow_guest_uploads":   channel.GetBool("allow_guest_uploads"),
		"require_auth_to_send":  channel.GetBool("require_auth_to_send"),
		"allowed_senders":       channel.GetString("allowed_senders"),
		"message_count":         channel.GetInt("message_count"),
		"max_members":           channel.GetInt("max_members"),
		"member_count":          channel.GetInt("member_count"),
		"created":               channel.GetDateTime("created").Time(),
		"updated":               channel.GetDateTime("updated").Time(),
	}

	return e.JSON(http.StatusOK, channelDetails)
}

// CreateChannel handles channel creation
// @Summary Create a new channel
// @Description Create a new channel (admin only)
// @Tags channels
// @Accept json
// @Produce json
// @Security ApiKeyAuth
// @Param body body dto.CreateChannelRequest true "Channel details"
// @Success 200 {object} dto.ChannelResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels [post]
func CreateChannel(e *core.RequestEvent, natsManager *nats.Manager) error {
	// Verify authentication and admin status
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}
	if err := auth.RequireAdmin()(e); err != nil {
		return err
	}

	data := struct {
		Name               string `json:"name"`
		Description        string `json:"description"`
		PersistMessages    *bool  `json:"persist_messages"`     // pointer to allow null
		MaxAgeDays         *int   `json:"max_age_days"`         // Max age in days for non-persistent channels
		MaxMsgs            *int   `json:"max_msgs"`             // Max messages for non-persistent channels
		AllowGuestMessages *bool  `json:"allow_guest_messages"` // Allow guests to send messages
		AllowGuestUploads  *bool  `json:"allow_guest_uploads"`  // Allow guests to upload files
		IsPrivate          *bool  `json:"is_private"`           // Private channel
	}{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if data.Name == "" {
		return e.BadRequestError("Channel name is required", nil)
	}

	// Check if channel already exists
	existing, err := e.App.FindRecordsByFilter(
		"channels",
		"name = {:name}",
		"",
		1,
		0,
		map[string]interface{}{"name": data.Name},
	)
	if err != nil {
		return e.InternalServerError("Failed to check existing channel", err)
	}
	if len(existing) > 0 {
		return e.BadRequestError("Channel already exists", nil)
	}

	// Create channel record
	collection, err := e.App.FindCollectionByNameOrId("channels")
	if err != nil {
		return e.InternalServerError("Failed to find channels collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("name", data.Name)
	record.Set("description", data.Description)
	record.Set("type", "public") // Default to public channel type

	// Default to true if not specified
	persistMessages := true
	if data.PersistMessages != nil {
		persistMessages = *data.PersistMessages
	}
	record.Set("persist_messages", persistMessages)
	record.Set("active", true)
	record.Set("message_count", 0)

	// Set permissions
	allowGuestMessages := true
	if data.AllowGuestMessages != nil {
		allowGuestMessages = *data.AllowGuestMessages
	}
	record.Set("allow_guest_messages", allowGuestMessages)

	allowGuestUploads := true
	if data.AllowGuestUploads != nil {
		allowGuestUploads = *data.AllowGuestUploads
	}
	record.Set("allow_guest_uploads", allowGuestUploads)

	isPrivate := false
	if data.IsPrivate != nil {
		isPrivate = *data.IsPrivate
	}
	record.Set("is_private", isPrivate)

	// Set retention settings for non-persistent channels
	if data.MaxAgeDays != nil {
		record.Set("max_age_days", *data.MaxAgeDays)
	} else {
		record.Set("max_age_days", 7) // Default 7 days
	}
	if data.MaxMsgs != nil {
		record.Set("max_msgs", *data.MaxMsgs)
	} else {
		record.Set("max_msgs", 1000) // Default 1000 messages
	}

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to create channel", err)
	}

	// Automatically add creator (admin) as owner of the channel
	// Get user ID from authenticated pubkey
	pubkey := auth.GetAuthPubkey(e)
	if pubkey != "" {
		users, err := e.App.FindRecordsByFilter("chat_users", "pubkey = {:pubkey}", "", 1, 0, map[string]interface{}{"pubkey": pubkey})
		if err == nil && len(users) > 0 {
			memberCollection, _ := e.App.FindCollectionByNameOrId("channel_members")
			memberRecord := core.NewRecord(memberCollection)
			memberRecord.Set("channel", record.Id)
			memberRecord.Set("user", users[0].Id)
			memberRecord.Set("role", "owner")
			e.App.Save(memberRecord)
		}
	}

	// Reload channels in NATS manager
	natsManager.ReloadChannels()

	// Publish channel creation event to NATS
	getCreatorPubkey := auth.GetAuthPubkey(e)
	channelEvent := nats.ChannelEvent{
		Type:      "created",
		ChannelID: record.Id,
		Channel: &nats.Channel{
			ID:          record.Id,
			Name:        record.GetString("name"),
			Description: record.GetString("description"),
			CreatedAt:   record.GetDateTime("created").Time(),
		},
		CreatedAt: time.Now(),
		CreatedBy: getCreatorPubkey,
	}

	if err := natsManager.PublishChannelEvent(channelEvent); err != nil {
		// Log error but don't fail the request
		log.Printf("[API] Failed to publish channel creation event: %v", err)
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":                   record.Id,
		"name":                 record.GetString("name"),
		"description":          record.GetString("description"),
		"type":                 record.GetString("type"),
		"persist_messages":     record.GetBool("persist_messages"),
		"message_count":        0,
		"allow_guest_messages": record.GetBool("allow_guest_messages"),
		"allow_guest_uploads":  record.GetBool("allow_guest_uploads"),
		"is_private":           record.GetBool("is_private"),
		"created":              record.GetDateTime("created").Time(),
	})
}

// UpdateChannel handles channel updates
func UpdateChannel(e *core.RequestEvent, natsManager *nats.Manager, orchestrator any) error {
	// Verify authentication and admin status
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}
	if err := auth.RequireAdmin()(e); err != nil {
		return err
	}

	id := e.Request.PathValue("id")
	if id == "" {
		return e.BadRequestError("Channel ID is required", nil)
	}

	record, err := e.App.FindRecordById("channels", id)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	data := struct {
		Description        *string `json:"description"`
		PersistMessages    *bool   `json:"persist_messages"`
		Active             *bool   `json:"active"`
		AllowGuestMessages *bool   `json:"allow_guest_messages"`
		AllowGuestUploads  *bool   `json:"allow_guest_uploads"`
		IsPrivate          *bool   `json:"is_private"`
	}{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	// Update fields if provided
	if data.Description != nil {
		record.Set("description", *data.Description)
	}
	if data.PersistMessages != nil {
		record.Set("persist_messages", *data.PersistMessages)
	}
	if data.Active != nil {
		record.Set("active", *data.Active)
	}
	if data.AllowGuestMessages != nil {
		record.Set("allow_guest_messages", *data.AllowGuestMessages)
	}
	if data.AllowGuestUploads != nil {
		record.Set("allow_guest_uploads", *data.AllowGuestUploads)
	}
	if data.IsPrivate != nil {
		record.Set("is_private", *data.IsPrivate)
	}

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to update channel", err)
	}

	// Reload channels in NATS manager
	natsManager.ReloadChannels()

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":                   record.Id,
		"name":                 record.GetString("name"),
		"description":          record.GetString("description"),
		"type":                 record.GetString("type"),
		"persist_messages":     record.GetBool("persist_messages"),
		"active":               record.GetBool("active"),
		"message_count":        record.GetInt("message_count"),
		"allow_guest_messages": record.GetBool("allow_guest_messages"),
		"allow_guest_uploads":  record.GetBool("allow_guest_uploads"),
		"is_private":           record.GetBool("is_private"),
	})
}

// isChannelOwner checks if the authenticated user is an owner of the channel
func isChannelOwner(app core.App, userID, channelID string) bool {
	membership, err := app.FindFirstRecordByData(
		"channel_members",
		"channel && user && role",
		channelID+"&&"+userID+"&&owner",
	)
	return err == nil && membership != nil
}

// DeactivateChannel soft deletes a channel
func DeactivateChannel(e *core.RequestEvent, natsManager *nats.Manager) error {
	// Verify authentication
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	id := e.Request.PathValue("id")
	if id == "" {
		return e.BadRequestError("Channel ID is required", nil)
	}

	record, err := e.App.FindRecordById("channels", id)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	// Check if user is admin or channel owner
	isAdmin := e.Get("isAdmin") != nil && e.Get("isAdmin").(bool)
	isOwner := isChannelOwner(e.App, authUser.Id, id)

	if !isAdmin && !isOwner {
		return e.ForbiddenError("Only admins or channel owners can delete channels", nil)
	}

	// Soft delete - just deactivate
	record.Set("active", false)
	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to deactivate channel", err)
	}

	// Reload channels in NATS manager
	natsManager.ReloadChannels()

	return e.JSON(http.StatusOK, map[string]string{"status": "deactivated"})
}

// DeleteChannel permanently deletes a channel
func DeleteChannel(e *core.RequestEvent, natsManager *nats.Manager, orchestrator any) error {
	// Verify authentication and admin status
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}
	if err := auth.RequireAdmin()(e); err != nil {
		return err
	}

	id := e.Request.PathValue("id")
	if id == "" {
		return e.BadRequestError("Channel ID is required", nil)
	}

	record, err := e.App.FindRecordById("channels", id)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	if orchestrator != nil {
		// Type assertion to call orchestrator methods
		if orch, ok := orchestrator.(interface {
			RemoveChannel(id string) error
		}); ok {
			if err := orch.RemoveChannel(id); err != nil {
				log.Printf("[API] Failed to remove channel '%s' from consumer: %v", id, err)
			}
		}
	}

	if err := e.App.Delete(record); err != nil {
		return e.InternalServerError("Failed to delete channel", err)
	}

	natsManager.ReloadChannels()

	return e.JSON(http.StatusOK, map[string]string{"status": "deleted"})
}

// ListAllChannels returns all channels for admin access (includes private channels)
// @Summary List all channels (admin only)
// @Description Get information about all channels including private channels (admin access required)
// @Tags channels
// @Accept json
// @Produce json
// @Security ApiKeyAuth
// @Success 200 {object} map[string]interface{} "Channels retrieved successfully"
// @Failure 401 {object} map[string]string "Unauthorized"
// @Failure 403 {object} map[string]string "Forbidden - admin access required"
// @Failure 500 {object} map[string]string "Internal server error"
// @Router /api/channels/all [get]
func ListAllChannels(e *core.RequestEvent) error {
	// Authenticate request
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return e.UnauthorizedError("Authentication failed", err)
	}

	// Check if user is admin
	if user.GetBool("is_admin") != true {
		return e.ForbiddenError("Admin access required", nil)
	}

	// Get all active channels, including private ones
	records, err := e.App.FindRecordsByFilter("channels", "active = {:active}", "created", 0, 0, map[string]interface{}{
		"active": true,
	})
	if err != nil {
		return e.InternalServerError("Failed to fetch channels", err)
	}

	channels := make([]map[string]interface{}, len(records))
	for i, record := range records {
		// Get member count if membership collection exists
		memberCount := 0
		if _, err := e.App.FindCollectionByNameOrId("channel_members"); err == nil {
			count, _ := e.App.CountRecords("channel_members", dbx.HashExp{"channel": record.Id})
			memberCount = int(count)
		}

		channels[i] = map[string]interface{}{
			"id":                   record.Id,
			"name":                 record.GetString("name"),
			"description":          record.GetString("description"),
			"type":                 record.GetString("type"),
			"is_private":           record.GetBool("is_private"),
			"persist_messages":     record.GetBool("persist_messages"),
			"allow_guest_messages": record.GetBool("allow_guest_messages"),
			"allow_guest_uploads":  record.GetBool("allow_guest_uploads"),
			"message_count":        record.GetInt("message_count"),
			"max_members":          record.GetInt("max_members"),
			"member_count":         memberCount,
			"created":              record.GetString("created"),
			"updated":              record.GetString("updated"),
			"created_by":           record.GetString("created_by"),
		}
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"success":  true,
		"channels": channels,
	})
}