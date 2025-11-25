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

	// Send a new channel message (enhanced)
	se.Router.POST("/api/channel-messages", func(e *core.RequestEvent) error {
		return SendChannelMessage(e, natsManager)
	})

	// Send a new group message
	se.Router.POST("/api/group-messages", func(e *core.RequestEvent) error {
		return SendGroupMessage(e, natsManager)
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
// @Param offset query int false "Number of messages to skip for pagination" example(0)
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
	offset := parseOffset(e.Request.URL.Query().Get("offset"), 0)

	messages, err := fetchPersistedMessagesWithOffset(e.App, channel, limit, offset)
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

// GetPersistedMessages returns persisted messages with optional filtering
// @Summary Get all persisted messages
// @Description Retrieve all persisted messages with optional channel filtering
// @Tags messages
// @Accept json
// @Produce json
// @Param channel query string false "Filter by channel name or ID"
// @Param limit query int false "Limit number of messages returned" example(50)
// @Param offset query int false "Number of messages to skip for pagination" example(0)
// @Success 200 {array} nats.Message "Array of persisted messages"
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/messages/persisted [get]
func GetPersistedMessages(e *core.RequestEvent) error {
	channel := e.Request.URL.Query().Get("channel")
	limit := parseLimit(e.Request.URL.Query().Get("limit"), 50)
	offset := parseOffset(e.Request.URL.Query().Get("offset"), 0)

	messages, err := fetchPersistedMessagesWithOffset(e.App, channel, limit, offset)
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

// SendGroupMessage handles sending a new group message
// @Summary Send a group message
// @Description Send a new message to a group channel with group-specific permissions
// @Tags group-messages
// @Accept json
// @Produce json
// @Param body body object true "Message details: { channel, content, message_id, timestamp, message_pubkey, message_signature, message_type?, reply_to? }"
// @Success 200 {object} nats.Message "Sent message details"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/group-messages [post]
func SendGroupMessage(e *core.RequestEvent, natsManager *nats.Manager) error {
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
		MessageType   string `json:"message_type,omitempty"`
		ReplyTo       string `json:"reply_to,omitempty"`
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

	// Set default message type if not provided
	messageType := data.MessageType
	if messageType == "" {
		messageType = "text"
	}

	// Validate message type
	validTypes := map[string]bool{"text": true, "image": true, "file": true, "system": true}
	if !validTypes[messageType] {
		return e.BadRequestError("Invalid message type. Must be one of: text, image, file, system", nil)
	}

	// Use authenticated user's info
	nickname := auth.GetAuthNickname(e)
	pubkey := auth.GetAuthPubkey(e)
	siteHost := auth.GetAuthSiteHost(e)
	userRecord, _ := auth.VerifyRequest(e.App, e.Request) // Get user record for user_id
	if nickname == "" || pubkey == "" {
		return e.UnauthorizedError("Invalid authentication", nil)
	}

	// Verify message pubkey matches auth pubkey
	if data.MessagePubkey != pubkey {
		return e.ForbiddenError("Message pubkey must match authenticated pubkey", nil)
	}

	// Resolve channel by ID and verify it's a group
	channel, err := e.App.FindRecordById("channels", data.Channel)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	// Verify this is a group channel
	if channel.GetString("type") != "group" {
		return e.BadRequestError("This endpoint is only for group channels", nil)
	}

	// Check group membership - user must be a member to send messages
	if userRecord == nil {
		return e.ForbiddenError("Authentication required to send messages to groups", nil)
	}

	memberRecords, err := e.App.FindRecordsByFilter(
		"channel_members",
		"channel = {:channelId} && user = {:userId}",
		"",
		1,
		0,
		map[string]interface{}{
			"channelId": channel.Id,
			"userId":    userRecord.Id,
		},
	)
	if err != nil || len(memberRecords) == 0 {
		return e.ForbiddenError("You must be a member of this group to send messages", nil)
	}

	// Check group-specific permissions based on member role
	memberRole := memberRecords[0].GetString("role")
	allowedSenders := channel.GetString("allowed_senders")

	if allowedSenders == "admins" && memberRole != "admin" && memberRole != "owner" {
		return e.ForbiddenError("Only group admins can send messages in this group", nil)
	}
	if allowedSenders == "owners" && memberRole != "owner" {
		return e.ForbiddenError("Only group owners can send messages in this group", nil)
	}

	// Create message object
	msg := nats.Message{
		ID:        data.MessageID,
		Channel:   channel.Id,
		Nickname:  nickname,
		Content:   data.Content,
		Timestamp: time.Unix(data.Timestamp, 0),
		Pubkey:    data.MessagePubkey,
		SiteHost:  siteHost,
		Signature: data.MessageSig,
		Type:      messageType,
		ReplyTo:   data.ReplyTo,
	}

	// Publish to NATS
	if err := natsManager.PublishMessage(msg); err != nil {
		return e.BadRequestError("Failed to send message", err)
	}

	// Persist to database if channel requires it
	if channel.GetBool("persist_messages") {
		// Use the same persistence logic as channel messages
		collection, err := e.App.FindCollectionByNameOrId("channel_messages")
		if err == nil {
			record := core.NewRecord(collection)
			record.Set("message_id", msg.ID)
			record.Set("channel", channel.Id)
			record.Set("content", msg.Content)
			record.Set("message_type", msg.Type)
			record.Set("sender_nickname", msg.Nickname)
			record.Set("timestamp", msg.Timestamp)
			record.Set("sender_pubkey", msg.Pubkey)
			record.Set("signature", msg.Signature)
			if userRecord != nil {
				record.Set("sender_id", userRecord.Id)
			}
			if msg.ReplyTo != "" {
				record.Set("reply_to", msg.ReplyTo)
			}
			record.Set("channel_record", channel.Id)

			if err := e.App.Save(record); err != nil {
				log.Printf("Warning: Failed to persist group message to database: %v", err)
			}
		} else {
			log.Printf("Warning: channel_messages collection not found: %v", err)
		}
	}

	// Update channel message count
	channel.Set("message_count", channel.GetInt("message_count")+1)
	if err := e.App.Save(channel); err != nil {
		log.Printf("Warning: Failed to update group message count: %v", err)
	}

	return e.JSON(http.StatusOK, msg)
}
