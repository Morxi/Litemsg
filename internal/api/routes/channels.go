package routes

import (
	"log"
	"net/http"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

func RegisterChannelRoutes(se *core.ServeEvent, natsManager *nats.Manager) {
	// Get channels list
	se.Router.GET("/api/channels", ListChannels)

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

// ListChannels returns a list of channels based on user's access level
// @Summary List channels
// @Description Get a list of all channels visible to the current user. Public channels are always visible. Private channels are only visible to members.
// @Tags channels
// @Accept json
// @Produce json
// @Success 200 {array} dto.ChannelResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels [get]
func ListChannels(e *core.RequestEvent) error {
	// We'll return public active channels by default.
	// For private channels, we need to check membership if authenticated.
	// Since GET /channels might be called by guests, we filter based on context.

	// First, fetch all public active channels
	publicRecords, err := e.App.FindRecordsByFilter("channels", "active = true && is_private = false", "-created", 0, 0, nil)
	if err != nil {
		return e.InternalServerError("Failed to fetch public channels", err)
	}

	// Map to store unique channels (to avoid duplicates if we merge lists)
	channelMap := make(map[string]*core.Record)
	for _, r := range publicRecords {
		channelMap[r.Id] = r
	}

	// If authenticated, fetch private channels where user is a member
	// We try to get auth info, but don't fail if not authenticated (guest)
	pubkey := auth.GetAuthPubkey(e)
	if pubkey != "" {
		// Find user ID from pubkey
		users, err := e.App.FindRecordsByFilter("chat_users", "pubkey = {:pubkey}", "", 1, 0, map[string]interface{}{"pubkey": pubkey})
		if err == nil && len(users) > 0 {
			userId := users[0].Id
			// Find memberships for this user
			memberships, err := e.App.FindRecordsByFilter("channel_members", "user = {:user}", "", 0, 0, map[string]interface{}{"user": userId})
			if err == nil {
				for _, m := range memberships {
					channelId := m.GetString("channel")
					// Fetch channel if active
					channel, err := e.App.FindRecordById("channels", channelId)
					if err == nil && channel.GetBool("active") {
						channelMap[channel.Id] = channel
					}
				}
			}
		}
	}

	// Convert to response format
	channels := make([]map[string]interface{}, 0, len(channelMap))
	for _, record := range channelMap {
		channels = append(channels, map[string]interface{}{
			"id":                   record.Id,
			"name":                 record.GetString("name"),
			"description":          record.GetString("description"),
			"persist_messages":     record.GetBool("persist_messages"),
			"message_count":        int(record.GetFloat("message_count")),
			"allow_guest_messages": record.GetBool("allow_guest_messages"),
			"allow_guest_uploads":  record.GetBool("allow_guest_uploads"),
			"is_private":           record.GetBool("is_private"),
			"created":              record.GetDateTime("created").Time(),
		})
	}

	return e.JSON(http.StatusOK, channels)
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

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":                   record.Id,
		"name":                 record.GetString("name"),
		"description":          record.GetString("description"),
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
		"persist_messages":     record.GetBool("persist_messages"),
		"active":               record.GetBool("active"),
		"message_count":        int(record.GetFloat("message_count")),
		"allow_guest_messages": record.GetBool("allow_guest_messages"),
		"allow_guest_uploads":  record.GetBool("allow_guest_uploads"),
		"is_private":           record.GetBool("is_private"),
	})
}

// DeactivateChannel soft deletes a channel
func DeactivateChannel(e *core.RequestEvent, natsManager *nats.Manager) error {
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
