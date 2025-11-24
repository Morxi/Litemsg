package routes

import (
	"log"
	"net/http"
	"time"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

// SendMessage handles sending a new channel message with enhanced permissions
// @Summary Send a channel message
// @Description Send a new message to a channel with enhanced features
// @Tags channel-messages
// @Accept json
// @Produce json
// @Param body body object true "Message details: { channel, content, message_id, timestamp, message_pubkey, message_signature, message_type?, reply_to? }"
// @Success 200 {object} nats.Message "Sent message details"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/channel-messages [post]
func SendChannelMessage(e *core.RequestEvent, natsManager *nats.Manager) error {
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

	// Resolve channel by ID or name
	channel, err := e.App.FindRecordById("channels", data.Channel)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	// Enhanced permission checking
	if err := checkChannelSendPermissions(e, channel, userRecord); err != nil {
		return err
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
		if err := persistChannelMessage(e, msg, channel, userRecord); err != nil {
			// Log the error but don't fail the request since NATS publish succeeded
			log.Printf("Warning: Failed to persist message to database: %v", err)
		}
	}

	// Update channel message count
	channel.Set("message_count", channel.GetInt("message_count")+1)
	if err := e.App.Save(channel); err != nil {
		log.Printf("Warning: Failed to update channel message count: %v", err)
	}

	return e.JSON(http.StatusOK, msg)
}

// checkChannelSendPermissions checks if user can send messages to the channel
func checkChannelSendPermissions(e *core.RequestEvent, channel *core.Record, userRecord *core.Record) error {
	// Check if channel requires authentication to send
	if channel.GetBool("require_auth_to_send") && userRecord == nil {
		return e.ForbiddenError("Authentication required to send messages in this channel", nil)
	}

	// Check allowed_senders setting
	allowedSenders := channel.GetString("allowed_senders")
	switch allowedSenders {
	case "all":
		// Everyone can send messages (already authenticated if required)
		return nil
	case "members":
		if userRecord == nil {
			return e.ForbiddenError("Channel membership required to send messages", nil)
		}
		// Check if user is a member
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
			return e.ForbiddenError("Channel membership required to send messages", nil)
		}
	case "admins":
		if userRecord == nil || !userRecord.GetBool("is_admin") {
			return e.ForbiddenError("Admin rights required to send messages in this channel", nil)
		}
	case "owners":
		if userRecord == nil {
			return e.ForbiddenError("Channel ownership required to send messages", nil)
		}
		// Check if user is the channel creator or admin
		createdBy := channel.GetString("created_by")
		if createdBy != userRecord.Id && !userRecord.GetBool("is_admin") {
			// Check channel membership for admin role
			memberRecords, err := e.App.FindRecordsByFilter(
				"channel_members",
				"channel = {:channelId} && user = {:userId} && role = {:role}",
				"",
				1,
				0,
				map[string]interface{}{
					"channelId": channel.Id,
					"userId":    userRecord.Id,
					"role":      "admin",
				},
			)
			if err != nil || len(memberRecords) == 0 {
				return e.ForbiddenError("Channel ownership required to send messages", nil)
			}
		}
	default:
		return e.InternalServerError("Invalid channel permissions configuration", nil)
	}

	return nil
}

// persistChannelMessage saves the message to the channel_messages table
func persistChannelMessage(e *core.RequestEvent, msg nats.Message, channel *core.Record, userRecord *core.Record) error {
	// Get channel_messages collection
	collection, err := e.App.FindCollectionByNameOrId("channel_messages")
	if err != nil {
		return err
	}

	// Create message record
	record := core.NewRecord(collection)
	record.Set("message_id", msg.ID)
	record.Set("channel", channel.Id)
	record.Set("content", msg.Content)
	record.Set("message_type", msg.Type)
	record.Set("sender_nickname", msg.Nickname)
	record.Set("timestamp", msg.Timestamp)
	record.Set("sender_pubkey", msg.Pubkey)
	record.Set("signature", msg.Signature)

	// Set user ID if available
	if userRecord != nil {
		record.Set("sender_id", userRecord.Id)
	}

	// Set reply_to if available
	if msg.ReplyTo != "" {
		record.Set("reply_to", msg.ReplyTo)
	}

	// Link to channel record
	if channel != nil {
		record.Set("channel_record", channel.Id)
	}

	// Save to database
	return e.App.Save(record)
}