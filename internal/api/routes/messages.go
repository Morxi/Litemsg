package routes

import (
	"log"
	"net/http"
	"time"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

func RegisterMessageRoutes(se *core.ServeEvent, natsManager *nats.Manager) {
	// Get persisted messages from DB
	se.Router.GET("/api/channels/{channel}/messages/persisted", GetPersistedChannelMessages)

	// Get messages from JetStream
	se.Router.GET("/api/channels/{channel}/messages", func(e *core.RequestEvent) error {
		return GetChannelMessages(e, natsManager)
	})

	// Send a new message (works for both channels and groups)
	se.Router.POST("/api/channel-messages", func(e *core.RequestEvent) error {
		log.Printf("[Routes] POST /api/channel-messages route hit")
		return SendChannelMessage(e, natsManager)
	})

	
	// Edit a message (only for persisted messages)
	se.Router.PATCH("/api/messages/{messageId}", func(e *core.RequestEvent) error {
		return EditMessage(e, natsManager)
	})

	// Delete a message (only for persisted messages)
	se.Router.DELETE("/api/messages/{messageId}", func(e *core.RequestEvent) error {
		return DeleteMessage(e, natsManager)
	})

	// General persisted messages endpoint
	se.Router.GET("/api/messages/persisted", GetPersistedMessages)

	// Archive statistics
	se.Router.GET("/api/messages/archive/stats", GetArchiveStats)
}

// GetPersistedChannelMessages returns persisted messages for a specific channel
// @Summary Get persisted messages for a channel
// @Description Retrieve persisted messages from the database for a specific channel (requires channel ID, not name)
// @Tags messages
// @Accept json
// @Produce json
// @Param channel path string true "Channel ID (not name)"
// @Param limit query int false "Limit number of messages returned" example(50)
// @Param offset query int false "Number of messages to skip for pagination" example(0)
// @Success 200 {array} nats.Message "Array of persisted messages"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/channels/{channel}/messages/persisted [get]
func GetPersistedChannelMessages(e *core.RequestEvent) error {
	channelId := e.Request.PathValue("channel")
	if channelId == "" {
		return e.BadRequestError("Channel ID is required", nil)
	}

	// Find the channel by ID only (no name fallback for security)
	channel, err := e.App.FindRecordById("channels", channelId)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	// Check if channel is private to determine if authentication is required
	isPrivate := channel.GetBool("is_private")
	var userRecord *core.Record

	// Only require authentication for private channels
	if isPrivate {
		// Try to verify authentication
		userRecord, err = auth.VerifyRequest(e.App, e.Request)
		if err != nil {
			// Not authenticated, deny access to private channel
			return e.ForbiddenError("Authentication required for private channels", err)
		}
	} else {
		// For public channels, try optional authentication but don't require it
		// Only attempt authentication if auth headers are present
		pubkeyHeader := e.Request.Header.Get("X-Pubkey")
		signatureHeader := e.Request.Header.Get("X-Signature")
		timestampHeader := e.Request.Header.Get("X-Timestamp")

		if pubkeyHeader != "" && signatureHeader != "" && timestampHeader != "" {
			userRecord, _ = auth.VerifyRequest(e.App, e.Request)
			// If authentication fails, we'll continue with userRecord = nil (guest access)
		}
		// If no auth headers, userRecord remains nil for guest access
	}

	// Check if user has access to this channel
	if err := checkChannelReadPermissions(e, channel, userRecord); err != nil {
		return err
	}

	limit := parseLimit(e.Request.URL.Query().Get("limit"), 50)
	offset := parseOffset(e.Request.URL.Query().Get("offset"), 0)

	messages, err := fetchPersistedMessagesByID(e.App, channelId, limit, offset)
	if err != nil {
		return e.InternalServerError("Failed to fetch persisted messages", err)
	}

	return e.JSON(http.StatusOK, messages)
}

// GetChannelMessages returns messages from JetStream for a channel
// @Summary Get messages from JetStream
// @Description Retrieve messages from JetStream for a specific channel (real-time messages)
// @Tags messages
// @Accept json
// @Produce json
// @Param channel path string true "Channel name or ID"
// @Param limit query int false "Limit number of messages returned" example(50)
// @Success 200 {array} nats.Message "Array of messages from JetStream"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels/{channel}/messages [get]
func GetChannelMessages(e *core.RequestEvent, natsManager *nats.Manager) error {
	channel := e.Request.PathValue("channel")
	if channel == "" {
		return e.BadRequestError("Channel is required", nil)
	}

	// Find the channel record in database
	channelRecords, err := e.App.FindRecordsByFilter("channels", "name = {:name}", "", 1, 0, map[string]interface{}{"name": channel})
	var channelRecord *core.Record
	var isPrivate bool
	var channelExistsInDB bool

	if err == nil && len(channelRecords) > 0 {
		channelRecord = channelRecords[0]
		isPrivate = channelRecord.GetBool("is_private")
		channelExistsInDB = true
	} else {
		// Channel not found in database, it might exist only in JetStream
		// Treat as public channel for safety (guests can read)
		log.Printf("[Messages] Channel %s not found in database, checking JetStream", channel)
		isPrivate = false
		channelExistsInDB = false
	}

	// Permission check for private channels
	if isPrivate && channelExistsInDB {
		// Try to verify authentication
		userRecord, authErr := auth.VerifyRequest(e.App, e.Request)

		if authErr != nil {
			// Not authenticated, deny access to private channel
			return e.ForbiddenError("Authentication required for private channels", authErr)
		}

		// Check if user is admin
		isAdmin := false
		if userRecord != nil {
			isAdmin = userRecord.GetBool("is_admin")
		}

		// If not admin, check membership
		if !isAdmin {
			// Check if user is a member of this channel
			memberRecords, err := e.App.FindRecordsByFilter(
				"channel_members",
				"channel = {:channelId} && user = {:userId}",
				"",
				1,
				0,
				map[string]interface{}{
					"channelId": channelRecord.Id,
					"userId":    userRecord.Id,
				},
			)

			if err != nil || len(memberRecords) == 0 {
				return e.ForbiddenError("You are not a member of this private channel", nil)
			}
		}
	}
	// For public channels or channels not in DB, no authentication required - guests can read messages

	// Parse limit parameter
	limit := parseLimit(e.Request.URL.Query().Get("limit"), 50)

	// Fetch messages from JetStream
	if natsManager != nil {
		messages, err := natsManager.FetchHistory(channel, limit)
		if err != nil {
			log.Printf("[Messages] Failed to fetch JetStream history for channel %s: %v", channel, err)
			// If JetStream fails and channel doesn't exist in DB, return empty array
			if !channelExistsInDB {
				return e.JSON(http.StatusOK, []nats.Message{})
			}
			return e.InternalServerError("Failed to fetch messages", err)
		}

		// Log if we found messages for a channel not in the database
		if !channelExistsInDB && len(messages) > 0 {
			log.Printf("[Messages] Found %d messages in JetStream for channel %s (not in DB)", len(messages), channel)
		}

		return e.JSON(http.StatusOK, messages)
	}

	// Fallback: return empty array if NATS manager is not available
	log.Printf("[Messages] NATS manager not available for channel %s", channel)
	return e.JSON(http.StatusOK, []nats.Message{})
}

// EditMessage handles editing a persisted message
// @Summary Edit a message
// @Description Edit a persisted message (only available for persistent channels)
// @Tags messages
// @Accept json
// @Produce json
// @Param messageId path string true "Message ID"
// @Param body.body.content body string true "New message content" example("Updated content")
// @Success 200 {object} object "Updated message details including edited flag"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/messages/{messageId} [patch]
func EditMessage(e *core.RequestEvent, natsManager *nats.Manager) error {
	// Verify authentication
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	messageId := e.Request.PathValue("messageId")
	if messageId == "" {
		return e.BadRequestError("Message ID is required", nil)
	}

	// Get authenticated user's nickname
	nickname := auth.GetAuthNickname(e)
	if nickname == "" {
		return e.UnauthorizedError("Invalid authentication", nil)
	}

	// Find the message by message_id
	records, err := e.App.FindRecordsByFilter(
		"channel_messages",
		"message_id = {:messageId}",
		"",
		1,
		0,
		map[string]interface{}{"messageId": messageId},
	)
	if err != nil || len(records) == 0 {
		return e.NotFoundError("Message not found", err)
	}

	record := records[0]

	// Verify that the user editing the message is the original sender or admin
	if record.GetString("nickname") != nickname && !auth.IsAdmin(e) {
		return e.ForbiddenError("You can only edit your own messages", nil)
	}

	// Check if the channel is persistent
	channelId := record.GetString("channel")
	channel, err := e.App.FindRecordById("channels", channelId)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	if !channel.GetBool("persist_messages") {
		return e.BadRequestError("Message editing is only available for persistent channels", nil)
	}

	// Parse update data
	data := struct {
		Content string `json:"content"`
	}{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if data.Content == "" {
		return e.BadRequestError("Message content is required", nil)
	}

	// Update the message
	record.Set("content", data.Content)
	record.Set("edited", true)
	record.Set("edited_at", time.Now())

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to update message", err)
	}

	// Send update notice to NATS (not persisted to DB)
	updateMsg := nats.Message{
		ID:        record.GetString("message_id"),
		Channel:   channelId,
		Nickname:  record.GetString("nickname"),
		Content:   data.Content,
		Timestamp: time.Now(),
		Type:      "update",
	}
	if err := natsManager.PublishMessage(updateMsg); err != nil {
		log.Printf("Failed to publish update notice: %v", err)
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":        record.GetString("message_id"),
		"channel":   record.GetString("channel"),
		"nickname":  record.GetString("nickname"),
		"content":   record.GetString("content"),
		"timestamp": record.GetDateTime("timestamp").Time(),
		"pubkey":    record.GetString("pubkey"),
		"signature": record.GetString("signature"),
		"edited":    record.GetBool("edited"),
		"edited_at": record.GetDateTime("edited_at").Time(),
	})
}

// DeleteMessage handles deleting a persisted message
// @Summary Delete a message
// @Description Delete a persisted message (only available for persistent channels)
// @Tags messages
// @Accept json
// @Produce json
// @Param messageId path string true "Message ID"
// @Success 200 {object} map[string]interface{} "{\"id\": \"message_id\", \"status\": \"deleted\", \"channel\": \"channel_id\"}"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/messages/{messageId} [delete]
func DeleteMessage(e *core.RequestEvent, natsManager *nats.Manager) error {
	// Verify authentication
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	messageId := e.Request.PathValue("messageId")
	if messageId == "" {
		return e.BadRequestError("Message ID is required", nil)
	}

	// Get authenticated user's nickname
	nickname := auth.GetAuthNickname(e)
	if nickname == "" {
		return e.UnauthorizedError("Invalid authentication", nil)
	}

	// Find the message by message_id
	records, err := e.App.FindRecordsByFilter(
		"channel_messages",
		"message_id = {:messageId}",
		"",
		1,
		0,
		map[string]interface{}{"messageId": messageId},
	)
	if err != nil || len(records) == 0 {
		return e.NotFoundError("Message not found", err)
	}

	record := records[0]

	// Verify that the user deleting the message is the original sender or admin
	if record.GetString("nickname") != nickname && !auth.IsAdmin(e) {
		return e.ForbiddenError("You can only delete your own messages", nil)
	}

	// Check if the channel is persistent
	channelId := record.GetString("channel")
	channel, err := e.App.FindRecordById("channels", channelId)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	if !channel.GetBool("persist_messages") {
		return e.BadRequestError("Message deletion is only available for persistent channels", nil)
	}

	// Delete the message from database
	if err := e.App.Delete(record); err != nil {
		return e.InternalServerError("Failed to delete message", err)
	}

	// Send delete notice to NATS (not persisted to DB)
	deleteMsg := nats.Message{
		ID:        messageId,
		Channel:   channelId,
		Nickname:  record.GetString("nickname"),
		Content:   "[Message deleted]",
		Timestamp: time.Now(),
		Type:      "delete",
	}
	if err := natsManager.PublishMessage(deleteMsg); err != nil {
		log.Printf("Failed to publish delete notice: %v", err)
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"id":      messageId,
		"status":  "deleted",
		"channel": channelId,
	})
}

// GetPersistedMessages returns persisted messages from accessible channels
// @Summary Get persisted messages from accessible channels
// @Description Retrieve persisted messages from channels the user has access to, with optional channel filtering
// @Tags messages
// @Accept json
// @Produce json
// @Param channel query string false "Filter by channel ID (not name)"
// @Param limit query int false "Limit number of messages returned" example(50)
// @Param offset query int false "Number of messages to skip for pagination" example(0)
// @Success 200 {array} nats.Message "Array of persisted messages"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/messages/persisted [get]
func GetPersistedMessages(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	channelId := e.Request.URL.Query().Get("channel")
	limit := parseLimit(e.Request.URL.Query().Get("limit"), 50)
	offset := parseOffset(e.Request.URL.Query().Get("offset"), 0)

	if channelId != "" {
		// Specific channel requested - validate access
		channel, err := e.App.FindRecordById("channels", channelId)
		if err != nil {
			return e.NotFoundError("Channel not found", err)
		}

		// Check if user has access to this channel
		if err := checkChannelReadPermissions(e, channel, user); err != nil {
			return err
		}

		// Fetch messages from this specific channel
		messages, err := fetchPersistedMessagesByID(e.App, channelId, limit, offset)
		if err != nil {
			return e.InternalServerError("Failed to fetch messages", err)
		}

		return e.JSON(http.StatusOK, messages)
	}

	// No specific channel - fetch from all accessible channels (more complex logic)
	// For now, return empty result as this endpoint should be used with a specific channel
	return e.JSON(http.StatusOK, []nats.Message{})
}

// GetArchiveStats returns statistics about archived messages
// @Summary Get archive statistics
// @Description Get statistics about total, archived, and active messages
// @Tags messages
// @Accept json
// @Produce json
// @Success 200 {object} object "Archive statistics including total_messages, archived_messages, active_messages"
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/messages/archive/stats [get]
func GetArchiveStats(e *core.RequestEvent) error {
	// Get total messages count
	totalCount, err := e.App.CountRecords("channel_messages")
	if err != nil {
		return e.InternalServerError("Failed to count messages", err)
	}

	// Get archived messages count
	archivedRecords, err := e.App.FindRecordsByFilter(
		"channel_messages",
		"archived = true",
		"",
		0,
		0,
		map[string]interface{}{},
	)
	if err != nil {
		return e.InternalServerError("Failed to count archived messages", err)
	}

	stats := map[string]interface{}{
		"total_messages":    totalCount,
		"archived_messages": len(archivedRecords),
		"active_messages":   totalCount - int64(len(archivedRecords)),
	}

	return e.JSON(http.StatusOK, stats)
}


