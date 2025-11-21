package routes

import (
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/google/uuid"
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

	// Create DM channel (authenticated users)
	se.Router.POST("/api/channels/dm", CreateDMChannel)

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
// @Description Get a list of all channels visible to the current user. Public channels are always visible. Private channels and DMs are only visible to members.
// @Tags channels
// @Accept json
// @Produce json
// @Success 200 {object} object
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels [get]
func ListChannels(e *core.RequestEvent) error {
	// We'll return public active channels by default.
	// For private channels and DMs, we need to check membership if authenticated.
	// Since GET /channels might be called by guests, we filter based on context.

	var userId string
	var userNickname string

	// Try to get auth info, but don't fail if not authenticated (guest)
	pubkey := auth.GetAuthPubkey(e)
	if pubkey != "" {
		// Find user ID from pubkey
		users, err := e.App.FindRecordsByFilter("chat_users", "pubkey = {:pubkey}", "", 1, 0, map[string]interface{}{"pubkey": pubkey})
		if err == nil && len(users) > 0 {
			userId = users[0].Id
			userNickname = users[0].GetString("nickname")
		}
	}

	publicChannels := []map[string]interface{}{}
	privateChannels := []map[string]interface{}{}
	dmChannels := []map[string]interface{}{}

	// If authenticated, get all channels where user is a member
	if userId != "" {
		// Find memberships for this user
		memberships, err := e.App.FindRecordsByFilter("channel_members", "user = {:user}", "", 0, 0, map[string]interface{}{"user": userId})
		if err == nil {
			for _, m := range memberships {
				channelId := m.GetString("channel")
				// Fetch channel if active
				channel, err := e.App.FindRecordById("channels", channelId)
				if err == nil && channel.GetBool("active") {
					channelData := map[string]interface{}{
						"id":                     channel.Id,
						"name":                   channel.GetString("name"),
						"description":            channel.GetString("description"),
						"persist_messages":       channel.GetBool("persist_messages"),
						"message_count":          channel.GetInt("message_count"),
						"allow_guest_messages":   channel.GetBool("allow_guest_messages"),
						"allow_guest_uploads":    channel.GetBool("allow_guest_uploads"),
						"is_private":             channel.GetBool("is_private"),
						"type":                   channel.GetString("type"),
						"max_members":            channel.GetInt("max_members"),
						"role":                   m.GetString("role"), // User's role in this channel
						"sort_order":             m.GetInt("sort_order"),
						"created":                channel.GetDateTime("created").Time(),
						"updated":                channel.GetDateTime("updated").Time(),
					}

					channelType := channel.GetString("type")

					// For DM channels, we need to show the other user's nickname as the name
					if channelType == "dm" {
						// Get the other user in the DM
						channelMemberships, _ := e.App.FindRecordsByFilter(
							"channel_members",
							"channel = {:channel} && user != {:user}",
							"",
							1, 0,
							map[string]interface{}{
								"channel": channel.Id,
								"user":    userId,
							},
						)

						if len(channelMemberships) > 0 {
							otherUserId := channelMemberships[0].GetString("user")
							otherUser, _ := e.App.FindRecordById("chat_users", otherUserId)
							if otherUser != nil {
								channelData["name"] = otherUser.GetString("nickname")
								channelData["target_user"] = map[string]interface{}{
									"id":       otherUser.Id,
									"nickname": otherUser.GetString("nickname"),
									"avatar":   otherUser.GetString("avatar"),
								}
							}
						}
						dmChannels = append(dmChannels, channelData)
					} else if channel.GetBool("is_private") {
						// Private group channels
						privateChannels = append(privateChannels, channelData)
					} else {
						// Public channels the user is a member of
						publicChannels = append(publicChannels, channelData)
					}
				}
			}
		}
	}

	// If guest or authenticated user, also include public channels they're not a member of
	// Only include public channels, exclude DMs and private channels
	allPublicRecords, err := e.App.FindRecordsByFilter("channels", "active = true && is_private = false && type = 'public'", "-created", 0, 0, nil)
	if err == nil {
		for _, record := range allPublicRecords {
			// Skip if user is already a member (already included above)
			alreadyMember := false
			for _, ch := range publicChannels {
				if ch["id"] == record.Id {
					alreadyMember = true
					break
				}
			}

			if !alreadyMember {
				publicChannels = append(publicChannels, map[string]interface{}{
					"id":                     record.Id,
					"name":                   record.GetString("name"),
					"description":            record.GetString("description"),
					"persist_messages":       record.GetBool("persist_messages"),
					"message_count":          record.GetInt("message_count"),
					"allow_guest_messages":   record.GetBool("allow_guest_messages"),
					"allow_guest_uploads":    record.GetBool("allow_guest_uploads"),
					"is_private":             record.GetBool("is_private"),
					"type":                   record.GetString("type"),
					"max_members":            record.GetInt("max_members"),
					"role":                   nil, // Not a member
					"sort_order":             0,
					"created":                record.GetDateTime("created").Time(),
					"updated":                record.GetDateTime("updated").Time(),
				})
			}
		}
	}

	// Return categorized channels
	return e.JSON(http.StatusOK, map[string]interface{}{
		"public_channels": publicChannels,
		"private_channels": privateChannels,
		"dm_channels":      dmChannels,
		"user_id":          userId,
		"user_nickname":    userNickname,
	})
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
		"message_count":        record.GetInt("message_count"),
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

// CreateDMChannel creates a new direct message channel between two users
// @Summary Create DM channel
// @Description Create a new direct message channel between the authenticated user and another user
// @Tags channels
// @Accept json
// @Produce json
// @Param request body CreateDMRequest true "DM creation request"
// @Success 201 {object} dto.ChannelResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/channels/dm [post]
func CreateDMChannel(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	var req struct {
		UserID string `json:"user_id" validate:"required"`
	}

	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if req.UserID == "" {
		return e.BadRequestError("User ID is required", nil)
	}

	// Cannot create DM with yourself
	if req.UserID == authUser.Id {
		return e.BadRequestError("Cannot create DM with yourself", nil)
	}

	// Check if target user exists
	targetUser, err := e.App.FindRecordById("chat_users", req.UserID)
	if err != nil {
		return e.NotFoundError("Target user not found", err)
	}

	// Check if DM already exists between these users
	// Get all channels where both users are members
	authMemberships, err := e.App.FindRecordsByFilter(
		"channel_members",
		"user = {:user}",
		"",
		0, 0,
		map[string]interface{}{"user": authUser.Id},
	)
	if err != nil {
		return e.InternalServerError("Failed to check existing DMs", err)
	}

	for _, membership := range authMemberships {
		channelRecord, err := e.App.FindRecordById("channels", membership.GetString("channel"))
		if err != nil {
			continue
		}

		// Check if this is a DM channel and contains the target user
		if channelRecord.GetString("type") == "dm" {
			targetMemberships, err := e.App.FindRecordsByFilter(
				"channel_members",
				"channel = {:channel} && user = {:user}",
				"",
				0, 0,
				map[string]interface{}{
					"channel": channelRecord.Id,
					"user":    targetUser.Id,
				},
			)
			if err == nil && len(targetMemberships) > 0 {
				// DM already exists, return it
				return e.JSON(http.StatusOK, map[string]interface{}{
					"id":                     channelRecord.Id,
					"name":                   targetUser.GetString("nickname"),
					"description":            channelRecord.GetString("description"),
					"persist_messages":       channelRecord.GetBool("persist_messages"),
					"active":                 channelRecord.GetBool("active"),
					"message_count":          channelRecord.GetInt("message_count"),
					"allow_guest_messages":   channelRecord.GetBool("allow_guest_messages"),
					"allow_guest_uploads":    channelRecord.GetBool("allow_guest_uploads"),
					"is_private":             channelRecord.GetBool("is_private"),
					"type":                   "dm",
					"created":                channelRecord.GetDateTime("created").Time(),
				})
			}
		}
	}

	// Create new DM channel
	channelCollection, err := e.App.FindCollectionByNameOrId("channels")
	if err != nil {
		return e.InternalServerError("Failed to find channels collection", err)
	}

	// Generate a unique name for the DM channel (used internally)
	dmName := fmt.Sprintf("dm_%s_%s", authUser.Id, req.UserID)

	channelRecord := core.NewRecord(channelCollection)
	channelRecord.Set("name", dmName) // Internal name, will be displayed as other user's nickname
	channelRecord.Set("type", "dm")
	channelRecord.Set("description", "")
	channelRecord.Set("persist_messages", true)
	channelRecord.Set("active", true)
	channelRecord.Set("message_count", 0)
	channelRecord.Set("max_age_days", 0)
	channelRecord.Set("max_msgs", 0)
	channelRecord.Set("max_members", 2) // DM has exactly 2 members
	channelRecord.Set("allow_guest_messages", false)
	channelRecord.Set("allow_guest_uploads", false)
	channelRecord.Set("is_private", true)

	if err := e.App.Save(channelRecord); err != nil {
		return e.InternalServerError("Failed to create DM channel", err)
	}

	// Add both users to the channel
	memberCollection, err := e.App.FindCollectionByNameOrId("channel_members")
	if err != nil {
		return e.InternalServerError("Failed to find channel members collection", err)
	}

	// Add authenticated user (as owner)
	authMember := core.NewRecord(memberCollection)
	authMember.Set("channel", channelRecord.Id)
	authMember.Set("user", authUser.Id)
	authMember.Set("role", "owner")
	if err := e.App.Save(authMember); err != nil {
		return e.InternalServerError("Failed to add authenticated user to DM", err)
	}

	// Add target user (as member)
	targetMember := core.NewRecord(memberCollection)
	targetMember.Set("channel", channelRecord.Id)
	targetMember.Set("user", targetUser.Id)
	targetMember.Set("role", "member")
	if err := e.App.Save(targetMember); err != nil {
		return e.InternalServerError("Failed to add target user to DM", err)
	}

	// Send system message to start the conversation
	messageID := uuid.New().String()
	messageCollection, err := e.App.FindCollectionByNameOrId("chat_messages")
	if err == nil {
		systemMsg := core.NewRecord(messageCollection)
		systemMsg.Set("message_id", messageID)
		systemMsg.Set("channel", dmName)
		systemMsg.Set("nickname", "System")
		systemMsg.Set("content", fmt.Sprintf("Direct message started between %s and %s",
			authUser.GetString("nickname"), targetUser.GetString("nickname")))
		systemMsg.Set("timestamp", time.Now().UTC())
		systemMsg.Set("pubkey", "")
		systemMsg.Set("signature", "")
		e.App.Save(systemMsg)
	}

	// Return the created DM channel
	return e.JSON(http.StatusCreated, map[string]interface{}{
		"id":                     channelRecord.Id,
		"name":                   targetUser.GetString("nickname"), // Display as other user's nickname
		"description":            "",
		"persist_messages":       true,
		"active":                 true,
		"message_count":          0,
		"allow_guest_messages":   false,
		"allow_guest_uploads":    false,
		"is_private":             true,
		"type":                   "dm",
		"created":                channelRecord.GetDateTime("created").Time(),
		"target_user": map[string]interface{}{
			"id":       targetUser.Id,
			"nickname": targetUser.GetString("nickname"),
			"avatar":   targetUser.GetString("avatar"),
		},
	})
}
