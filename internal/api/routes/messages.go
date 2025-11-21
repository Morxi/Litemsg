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

	// Send a new message
	se.Router.POST("/api/messages", func(e *core.RequestEvent) error {
		return SendMessage(e, natsManager)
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
// @Description Retrieve persisted messages from the database for a specific channel
// @Tags messages
// @Accept json
// @Produce json
// @Param channel path string true "Channel name or ID"
// @Param limit query int false "Limit number of messages returned" example(50)
// @Success 200 {array} nats.Message "Array of persisted messages"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels/{channel}/messages/persisted [get]
func GetPersistedChannelMessages(e *core.RequestEvent) error {
	channel := e.Request.PathValue("channel")
	if channel == "" {
		return e.BadRequestError("Channel is required", nil)
	}

	limit := parseLimit(e.Request.URL.Query().Get("limit"), 50)

	messages, err := fetchPersistedMessages(e.App, channel, limit)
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

// SendMessage handles sending a new message
// @Summary Send a message
// @Description Send a new message to a channel
// @Tags messages
// @Accept json
// @Produce json
// @Param body body object true "Message details"
// @Param body.channel body string true "Channel name or ID" example("general")
// @Param body.content body string true "Message content" example("Hello, world!")
// @Param body.message_id body string true "Unique message ID"
// @Param body.timestamp body integer true "Message timestamp in Unix seconds"
// @Param body.message_pubkey body string true "Message sender's ed25519 public key"
// @Param body.message_signature body string true "Message signature"
// @Success 200 {object} nats.Message "Sent message details"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/messages [post]
func SendMessage(e *core.RequestEvent, natsManager *nats.Manager) error {
	// Verify authentication
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	data := struct {
		Channel       string `json:"channel"`
		Content       string `json:"content"`
		MessageID     string `json:"message_id"`
		Timestamp     int64  `json:"timestamp"`
		MessagePubkey string `json:"message_pubkey"`
		MessageSig    string `json:"message_signature"`
	}{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if data.Channel == "" || data.Content == "" {
		return e.BadRequestError("Channel and content are required", nil)
	}

	if data.MessagePubkey == "" || data.MessageSig == "" {
		return e.BadRequestError("Message signature required", nil)
	}

	// Use authenticated user's info
	nickname := auth.GetAuthNickname(e)
	pubkey := auth.GetAuthPubkey(e)
	siteHost := auth.GetAuthSiteHost(e)
	if nickname == "" || pubkey == "" {
		return e.UnauthorizedError("Invalid authentication", nil)
	}

	// Verify message pubkey matches auth pubkey
	if data.MessagePubkey != pubkey {
		return e.ForbiddenError("Message pubkey must match authenticated pubkey", nil)
	}

	// CHECK PERMISSIONS
	channelRecord, err := e.App.FindRecordsByFilter(
		"channels",
		"name = {:name}",
		"",
		1,
		0,
		map[string]interface{}{"name": data.Channel},
	)
	if err != nil || len(channelRecord) == 0 {
		// Channel possibly doesn't exist in DB (NATS only?), or deleted.
	} else {
		channel := channelRecord[0]
		isAdmin := auth.IsAdmin(e)

		// 1. Private Channel Check
		if channel.GetBool("is_private") && !isAdmin {
			// Must be a member
			// Find user ID
			users, err := e.App.FindRecordsByFilter("chat_users", "pubkey = {:pubkey}", "", 1, 0, map[string]interface{}{"pubkey": pubkey})
			if err != nil || len(users) == 0 {
				return e.ForbiddenError("Access denied to private channel", nil)
			}
			userId := users[0].Id

			members, err := e.App.FindRecordsByFilter("channel_members", "channel = {:channel} && user = {:user}", "", 1, 0, map[string]interface{}{"channel": channel.Id, "user": userId})
			if err != nil || len(members) == 0 {
				return e.ForbiddenError("You are not a member of this private channel", nil)
			}
		}

		// 2. Guest Restrictions
		if !isAdmin {
			// If private channel, member check passed above.
			// If public, check guest flag.
			if !channel.GetBool("is_private") && !channel.GetBool("allow_guest_messages") {
				return e.ForbiddenError("Guests are not allowed to send messages in this channel", nil)
			}
		}
	}

	msg := nats.Message{
		ID:        data.MessageID,
		Channel:   data.Channel,
		Nickname:  nickname,
		Content:   data.Content,
		Timestamp: time.Unix(data.Timestamp, 0),
		Pubkey:    data.MessagePubkey,
		SiteHost:  siteHost,
		Signature: data.MessageSig,
	}

	if err := natsManager.PublishMessage(msg); err != nil {
		return e.BadRequestError("Failed to send message", err)
	}

	return e.JSON(http.StatusOK, msg)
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
		"chat_messages",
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
		"chat_messages",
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

// GetPersistedMessages returns persisted messages with optional filtering
// @Summary Get all persisted messages
// @Description Retrieve all persisted messages with optional channel filtering
// @Tags messages
// @Accept json
// @Produce json
// @Param channel query string false "Filter by channel name or ID"
// @Param limit query int false "Limit number of messages returned" example(50)
// @Success 200 {array} nats.Message "Array of persisted messages"
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/messages/persisted [get]
func GetPersistedMessages(e *core.RequestEvent) error {
	channel := e.Request.URL.Query().Get("channel")
	limit := parseLimit(e.Request.URL.Query().Get("limit"), 50)

	messages, err := fetchPersistedMessages(e.App, channel, limit)
	if err != nil {
		return e.InternalServerError("Failed to fetch messages", err)
	}

	return e.JSON(http.StatusOK, messages)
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
	totalCount, err := e.App.CountRecords("chat_messages")
	if err != nil {
		return e.InternalServerError("Failed to count messages", err)
	}

	// Get archived messages count
	archivedRecords, err := e.App.FindRecordsByFilter(
		"chat_messages",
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
