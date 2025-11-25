package routes

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"time"

	"strings"

	"github.com/google/uuid"
	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/morxi/NiteChat/internal/websocket"
	"github.com/pocketbase/pocketbase/core"
)

// Helper function to check if a string contains a substring (case-insensitive)
func containsString(s, substr string) bool {
	return strings.Contains(strings.ToLower(s), strings.ToLower(substr))
}

// RegisterConversationMessageRoutes registers message-related routes for conversations
func RegisterConversationMessageRoutes(se *core.ServeEvent, wsManager *websocket.Manager, natsManager *nats.Manager) {
	// Get conversation messages
	se.Router.GET("/api/conversations/{id}/messages", GetConversationMessages)

	// Send message
	se.Router.POST("/api/conversations/{id}/messages", func(e *core.RequestEvent) error {
		return SendConversationMessage(e, wsManager, natsManager)
	})

	// Edit message
	se.Router.PATCH("/api/conversations/{conversationId}/messages/{messageId}", EditConversationMessage)

	// Delete message
	se.Router.DELETE("/api/conversations/{conversationId}/messages/{messageId}", DeleteConversationMessage)

	// Mark messages as read
	se.Router.POST("/api/conversations/{id}/read", MarkMessagesAsRead)
}

// Message types and structures
type Message struct {
	ID             string       `json:"id"`
	ConversationID string       `json:"conversation_id"`
	SenderID       string       `json:"sender_id"`
	Content        string       `json:"content"`
	MessageType    string       `json:"message_type"`
	Attachments    []Attachment `json:"attachments,omitempty"`
	Timestamp      time.Time    `json:"timestamp"`
	ReplyTo        string       `json:"reply_to,omitempty"`
	Edited         bool         `json:"edited"`
	EditedAt       *time.Time   `json:"edited_at,omitempty"`
	Deleted        bool         `json:"deleted"`
	SenderInfo     UserInfo     `json:"sender_info"`
}

type Attachment struct {
	ID           string `json:"id"`
	Filename     string `json:"filename"`
	OriginalName string `json:"original_name"`
	MimeType     string `json:"mime_type"`
	Size         int64  `json:"size"`
	URL          string `json:"url"`
}

type UserInfo struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	Avatar   string `json:"avatar"`
}

type SendMessageRequest struct {
	Content     string                  `json:"content" validate:"required"`
	MessageType string                  `json:"message_type"`
	ReplyTo     string                  `json:"reply_to,omitempty"`
	Attachments []SendMessageAttachment `json:"attachments,omitempty"`
}

type SendMessageAttachment struct {
	ID       string `json:"id"`
	Filename string `json:"filename"`
}

type EditMessageRequest struct {
	Content string `json:"content" validate:"required"`
}

type MessagesResponse struct {
	Messages []Message `json:"messages"`
	HasMore  bool      `json:"has_more"`
	Total    int       `json:"total"`
}

// GetConversationMessages retrieves messages from a conversation
// @Summary Get conversation messages
// @Description Get paginated messages from a conversation
// @Tags conversation-messages
// @Accept json
// @Produce json
// @Param id path string true "Conversation ID"
// @Param limit query int false "Number of messages to return (max 100, default 50)"
// @Param before query string false "Get messages before this message ID (for pagination)"
// @Success 200 {object} MessagesResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/conversations/{id}/messages [get]
func GetConversationMessages(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	conversationID := e.Request.PathValue("id")
	if conversationID == "" {
		return e.BadRequestError("Conversation ID is required", nil)
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	// Check if user is a member of this conversation
	members, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"conversation = {:conversation} && user = {:user}",
		"", 1, 0,
		map[string]interface{}{
			"conversation": conversationID,
			"user":         authUser.Id,
		},
	)
	if err != nil || len(members) == 0 {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	// Parse query parameters
	limit := int64(50) // default limit
	if limitStr := e.Request.URL.Query().Get("limit"); limitStr != "" {
		if parsedLimit, err := ParseInt64(limitStr); err == nil && parsedLimit > 0 && parsedLimit <= 100 {
			limit = parsedLimit
		}
	}

	beforeID := e.Request.URL.Query().Get("before")

	// Build query filter
	filter := "conversation_id = {:conversation_id} && deleted = false"
	params := map[string]interface{}{
		"conversation_id": conversationID,
	}

	if beforeID != "" {
		filter += " && timestamp < (SELECT timestamp FROM private_messages WHERE message_id = {:before_id})"
		params["before_id"] = beforeID
	}

	// Get messages
	records, err := e.App.FindRecordsByFilter(
		"private_messages",
		filter,
		"-timestamp",
		int(limit),
		0,
		params,
	)
	if err != nil {
		return e.InternalServerError("Failed to fetch messages", err)
	}

	messages := make([]Message, 0, len(records))

	for _, record := range records {
		// Get sender info
		senderRecord, err := e.App.FindRecordById("chat_users", record.GetString("sender"))
		if err != nil {
			continue
		}

		// Parse attachments
		var attachments []Attachment
		if attachmentsJSON := record.GetString("attachments"); attachmentsJSON != "" {
			json.Unmarshal([]byte(attachmentsJSON), &attachments)
		}

		message := Message{
			ID:             record.Id,
			ConversationID: record.GetString("conversation_id"),
			SenderID:       record.GetString("sender"),
			Content:        record.GetString("content"),
			MessageType:    record.GetString("message_type"),
			Attachments:    attachments,
			Timestamp:      record.GetDateTime("timestamp").Time(),
			ReplyTo:        record.GetString("reply_to"),
			Edited:         record.GetBool("edited"),
			Deleted:        record.GetBool("deleted"),
			SenderInfo: UserInfo{
				ID:       senderRecord.Id,
				Nickname: senderRecord.GetString("nickname"),
				Avatar:   senderRecord.GetString("avatar"),
			},
		}

		if record.GetBool("edited") {
			editedAt := record.GetDateTime("edited_at").Time()
			message.EditedAt = &editedAt
		}

		messages = append(messages, message)
	}

	// Check if there are more messages
	hasMore := len(records) == int(limit)
	total := len(messages)

	return e.JSON(http.StatusOK, MessagesResponse{
		Messages: messages,
		HasMore:  hasMore,
		Total:    total,
	})
}

// SendConversationMessage sends a new message to a conversation
// @Summary Send message
// @Description Send a new message to a conversation
// @Tags conversation-messages
// @Accept json
// @Produce json
// @Param id path string true "Conversation ID"
// @Param request body SendMessageRequest true "Message to send"
// @Success 201 {object} Message
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/conversations/{id}/messages [post]
func SendConversationMessage(e *core.RequestEvent, wsManager *websocket.Manager, natsManager *nats.Manager) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	conversationID := e.Request.PathValue("id")
	if conversationID == "" {
		return e.BadRequestError("Conversation ID is required", nil)
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	var convRecord *core.Record
	var membership *core.Record

    // Check if user is a member of this conversation
    members, err := e.App.FindRecordsByFilter(
        "private_conversation_members",
        "conversation = {:conversation} && user = {:user}",
        "", 1, 0,
        map[string]interface{}{
            "conversation": conversationID,
            "user":         authUser.Id,
        },
    )
    if err == nil && len(members) > 0 {
        membership = members[0]
    }

    // If user is not a member (either query errored or returned zero records), try to automatically add them
    if membership == nil {
        // First check if conversation exists and is private_message type
        convRecord, err := e.App.FindRecordById("private_conversations", conversationID)
        if err != nil {
            return e.NotFoundError("Conversation not found", err)
        }

		// Only auto-add members for private_message type conversations
		if convRecord.GetString("type") != "private_message" {
			return e.ForbiddenError("You are not a member of this conversation", nil)
		}

		// Check if the other participant allows private messages
		// Get existing members to find the other participant
		existingMembers, err := e.App.FindRecordsByFilter(
			"private_conversation_members",
			"conversation = {:conversationId}",
			"", 20, 0,
			map[string]interface{}{"conversationId": conversationID},
		)
		if err != nil || len(existingMembers) == 0 {
			return e.ForbiddenError("Cannot verify conversation participants", nil)
		}

		// Find the other participant (not the current user)
		var otherParticipant *core.Record
		for _, member := range existingMembers {
			if member.GetString("user") != authUser.Id {
				otherParticipant = member
				break
			}
		}
		if otherParticipant == nil {
			return e.ForbiddenError("Cannot find conversation participant", nil)
		}

		// Get the other participant's user record to check privacy settings
		otherUser, err := e.App.FindRecordById("chat_users", otherParticipant.GetString("user"))
		if err != nil {
			return e.ForbiddenError("Cannot find conversation participant", nil)
		}

		// Check privacy settings
		privateMessagePolicy := otherUser.GetString("private_message_policy")
		if privateMessagePolicy == "disabled" {
			return e.ForbiddenError("User does not allow private messages", nil)
		}
		if privateMessagePolicy == "contacts_only" {
			// For now, allow since we don't have contact system implemented yet
			// TODO: Check if users are contacts when contact system is implemented
		}

		// Try to create membership record with retry logic for concurrent requests
		membersCollection, err := e.App.FindCollectionByNameOrId("private_conversation_members")
		if err != nil {
			return e.InternalServerError("Failed to find members collection", err)
		}

        // First, try to find the record again in case it was created by a concurrent request
        members, findErr := e.App.FindRecordsByFilter(
            "private_conversation_members",
            "conversation = {:conversation} && user = {:user}",
            "", 1, 0,
            map[string]interface{}{
                "conversation": conversationID,
                "user":         authUser.Id,
            },
        )
        if findErr == nil && len(members) > 0 {
            membership = members[0]
        }
        if membership != nil {
            // Record was created by another request, just use it
            log.Printf("Found existing membership for user %s in conversation %s", authUser.GetString("nickname"), conversationID)
        } else {
            // Create new membership record for the user
            newMembership := core.NewRecord(membersCollection)
            newMembership.Set("conversation", conversationID)
            newMembership.Set("user", authUser.Id)
            newMembership.Set("role", "participant")
            newMembership.Set("muted", false)
            newMembership.Set("joined_at", time.Now())

            if err := e.App.Save(newMembership); err != nil {
                // On any error, try to detect common constraint/race conditions and recheck.
                // We've seen different backends/localizations return varying messages, so be liberal here.
                errStr := err.Error()
                isMaybeUnique := errStr == "约束失败" ||
                    (errStr != "" && (containsString(errStr, "UNIQUE") ||
                        containsString(errStr, "unique") ||
                        containsString(errStr, "duplicate") ||
                        containsString(errStr, "约束") ||
                        containsString(errStr, "constraint")))

                // Always recheck membership in case another concurrent request created it.
                if members, reErr := e.App.FindRecordsByFilter(
                    "private_conversation_members",
                    "conversation = {:conversation} && user = {:user}",
                    "", 1, 0,
                    map[string]interface{}{
                        "conversation": conversationID,
                        "user":         authUser.Id,
                    },
                ); reErr == nil && len(members) > 0 {
                    membership = members[0]
                    log.Printf("Found membership after save error (concurrent creation?) for user %s in conversation %s: %v", authUser.GetString("nickname"), conversationID, err)
                } else if isMaybeUnique {
                    // If we suspect a uniqueness race but couldn't fetch immediately, return a clearer error
                    // to avoid 500s that confuse the client.
                    return e.ForbiddenError("You are not a member of this conversation", nil)
                } else {
                    // Unknown failure - keep the error but avoid leaking DB internals
                    return e.InternalServerError("Failed to add user to conversation", err)
                }
            } else {
                membership = newMembership
                log.Printf("Auto-added user %s to conversation %s", authUser.GetString("nickname"), conversationID)
            }
        }
    }

    // Check if user is not muted
    if membership != nil && membership.GetBool("muted") {
        return e.ForbiddenError("You cannot send messages in muted conversations", nil)
    }

	var req SendMessageRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if req.Content == "" {
		return e.BadRequestError("Message content is required", nil)
	}

	// Set default message type
	if req.MessageType == "" {
		req.MessageType = "text"
	}

	// Validate message type
	validTypes := map[string]bool{
		"text":   true,
		"image":  true,
		"file":   true,
		"system": true,
	}
	if !validTypes[req.MessageType] {
		return e.BadRequestError("Invalid message type", nil)
	}

	// Check if conversation is active (use convRecord if already fetched)
	if convRecord == nil {
		convRecord, err = e.App.FindRecordById("private_conversations", conversationID)
		if err != nil {
			return e.NotFoundError("Conversation not found", err)
		}
	}

	if !convRecord.GetBool("active") {
		return e.ForbiddenError("Cannot send messages to inactive conversations", nil)
	}

	// Validate reply_to if provided
	if req.ReplyTo != "" {
		replyToMessages, err := e.App.FindRecordsByFilter(
			"private_messages",
			"message_id = {:message_id}",
			"", 1, 0,
			map[string]interface{}{
				"message_id": req.ReplyTo,
			},
		)
		if err != nil || len(replyToMessages) == 0 || replyToMessages[0].GetString("conversation_id") != conversationID {
			return e.BadRequestError("Invalid reply_to message ID", nil)
		}
		_ = replyToMessages[0] // Use the message implicitly for validation
	}

	// Create new message
	messageID := uuid.New().String()
	msgCollection, err := e.App.FindCollectionByNameOrId("private_messages")
	if err != nil {
		return e.InternalServerError("Failed to find messages collection", err)
	}

	messageRecord := core.NewRecord(msgCollection)
	messageRecord.Set("conversation_id", conversationID)
	messageRecord.Set("message_id", messageID)
	messageRecord.Set("sender", authUser.Id)
	messageRecord.Set("content", req.Content)
	messageRecord.Set("message_type", req.MessageType)
	messageRecord.Set("timestamp", time.Now().UTC())
	messageRecord.Set("reply_to", req.ReplyTo)
	messageRecord.Set("edited", false)
	messageRecord.Set("deleted", false)

	// Add digital signature for authenticated users
	if pubkey, signature := auth.GetRequestSignature(e); pubkey != "" && signature != "" {
		messageRecord.Set("pubkey", pubkey)
		messageRecord.Set("signature", signature)
	}

	// Process attachments if any
	if len(req.Attachments) > 0 {
		// TODO: Validate attachment IDs belong to the user and conversation
		attachmentsJSON, _ := json.Marshal(req.Attachments)
		messageRecord.Set("attachments", string(attachmentsJSON))
	}

	if err := e.App.Save(messageRecord); err != nil {
		return e.InternalServerError("Failed to send message", err)
	}

	// Send real-time notification via WebSocket Manager to conversation participants
	if wsManager != nil {
		// Get all conversation members
		allMembers, err := e.App.FindRecordsByFilter(
			"private_conversation_members",
			"conversation = {:conversationId}",
			"", 50, 0,
			map[string]interface{}{"conversationId": conversationID},
		)
		if err == nil {
			// Create message payload for NATS
			messagePayload := map[string]interface{}{
				"type":             "conversation_message",
				"conversation_id": conversationID,
				"message_id":       messageID,
				"sender_id":        authUser.Id,
				"sender_nickname":  authUser.GetString("nickname"),
				"content":          req.Content,
				"message_type":     req.MessageType,
				"timestamp":        time.Now().UTC(),
				"reply_to":         req.ReplyTo,
				"attachments":      req.Attachments,
			}

			// Add signature if available
			if pubkey, signature := auth.GetRequestSignature(e); pubkey != "" && signature != "" {
				messagePayload["sender_pubkey"] = pubkey
				messagePayload["signature"] = signature
			}

			// Send to each member's user topic
			for _, member := range allMembers {
				if member.GetString("user") != authUser.Id { // Don't send to sender
					userTopic, err := wsManager.GetUserTopicPrefix(member.GetString("user"))
					if err != nil {
						log.Printf("Failed to get user topic for %s: %v", member.GetString("user"), err)
						continue
					}

					// Publish to user's private topic
					topic := fmt.Sprintf("%s.conversation.%s", userTopic, conversationID)

					// Create NATS message
					natsMsg := nats.Message{
						ID:        messageID,
						Channel:   topic,
						Nickname:  authUser.GetString("nickname"),
						Content:   req.Content,
						Timestamp: time.Now(),
						Type:      "conversation_message",
					}

					// Add signature if available
					if pubkey, signature := auth.GetRequestSignature(e); pubkey != "" && signature != "" {
						natsMsg.Pubkey = pubkey
						natsMsg.Signature = signature
					}

					// Publish to NATS
					if err := natsManager.PublishMessage(natsMsg); err != nil {
						log.Printf("Failed to publish conversation message to NATS topic %s: %v", topic, err)
					} else {
						log.Printf("Published conversation message to topic: %s", topic)
					}
				}
			}
		} else {
			log.Printf("Failed to get conversation members for NATS push: %v", err)
		}
	}

	// Update conversation's updated timestamp
	convRecord.Set("updated", time.Now().UTC())
	if err := e.App.Save(convRecord); err != nil {
		// Log error but don't fail the message send
		fmt.Printf("Failed to update conversation timestamp: %v\n", err)
	}

	// Convert attachments for response payload
	attachments := make([]Attachment, 0, len(req.Attachments))
	for _, att := range req.Attachments {
		attachments = append(attachments, Attachment{
			ID:       att.ID,
			Filename: att.Filename,
		})
	}

	// Return the sent message
	response := Message{
		ID:             messageRecord.Id,
		ConversationID: conversationID,
		SenderID:       authUser.Id,
		Content:        req.Content,
		MessageType:    req.MessageType,
		Attachments:    attachments,
		Timestamp:      messageRecord.GetDateTime("timestamp").Time(),
		ReplyTo:        req.ReplyTo,
		Edited:         false,
		Deleted:        false,
		SenderInfo: UserInfo{
			ID:       authUser.Id,
			Nickname: authUser.GetString("nickname"),
			Avatar:   authUser.GetString("avatar"),
		},
	}

	return e.JSON(http.StatusCreated, response)
}

// EditConversationMessage edits an existing message
// @Summary Edit message
// @Description Edit an existing message (only sender can edit)
// @Tags conversation-messages
// @Accept json
// @Produce json
// @Param conversationId path string true "Conversation ID"
// @Param messageId path string true "Message ID"
// @Param request body EditMessageRequest true "Edited message content"
// @Success 200 {object} Message
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/conversations/{conversationId}/messages/{messageId} [patch]
func EditConversationMessage(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	conversationID := e.Request.PathValue("conversationId")
	messageID := e.Request.PathValue("messageId")

	if conversationID == "" || messageID == "" {
		return e.BadRequestError("Conversation ID and Message ID are required", nil)
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	// Check if user is a member of this conversation
	members, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"conversation = {:conversation} && user = {:user}",
		"", 1, 0,
		map[string]interface{}{
			"conversation": conversationID,
			"user":         authUser.Id,
		},
	)
	if err != nil || len(members) == 0 {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	// Find the message
	messages, err := e.App.FindRecordsByFilter(
		"private_messages",
		"conversation_id = {:conversation_id} && message_id = {:message_id}",
		"", 1, 0,
		map[string]interface{}{
			"conversation_id": conversationID,
			"message_id":      messageID,
		},
	)
	if err != nil || len(messages) == 0 {
		return e.NotFoundError("Message not found", err)
	}
	messageRecord := messages[0]

	// Check if user is the sender
	if messageRecord.GetString("sender") != authUser.Id {
		return e.ForbiddenError("You can only edit your own messages", nil)
	}

	// Check if message is deleted
	if messageRecord.GetBool("deleted") {
		return e.BadRequestError("Cannot edit deleted messages", nil)
	}

	var req EditMessageRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if req.Content == "" {
		return e.BadRequestError("Message content is required", nil)
	}

	// Update message
	messageRecord.Set("content", req.Content)
	messageRecord.Set("edited", true)
	messageRecord.Set("edited_at", time.Now().UTC())

	if err := e.App.Save(messageRecord); err != nil {
		return e.InternalServerError("Failed to edit message", err)
	}

	// Return the edited message
	senderRecord, _ := e.App.FindRecordById("chat_users", authUser.Id)

	response := Message{
		ID:             messageRecord.Id,
		ConversationID: conversationID,
		SenderID:       authUser.Id,
		Content:        req.Content,
		MessageType:    messageRecord.GetString("message_type"),
		Timestamp:      messageRecord.GetDateTime("timestamp").Time(),
		ReplyTo:        messageRecord.GetString("reply_to"),
		Edited:         true,
		Deleted:        false,
		SenderInfo: UserInfo{
			ID:       authUser.Id,
			Nickname: senderRecord.GetString("nickname"),
			Avatar:   senderRecord.GetString("avatar"),
		},
	}

	editedAt := messageRecord.GetDateTime("edited_at").Time()
	response.EditedAt = &editedAt

	return e.JSON(http.StatusOK, response)
}

// DeleteConversationMessage deletes a message
// @Summary Delete message
// @Description Delete a message (soft delete, only sender can delete)
// @Tags conversation-messages
// @Accept json
// @Produce json
// @Param conversationId path string true "Conversation ID"
// @Param messageId path string true "Message ID"
// @Success 200 {object} map[string]string
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/conversations/{conversationId}/messages/{messageId} [delete]
func DeleteConversationMessage(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	conversationID := e.Request.PathValue("conversationId")
	messageID := e.Request.PathValue("messageId")

	if conversationID == "" || messageID == "" {
		return e.BadRequestError("Conversation ID and Message ID are required", nil)
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	// Check if user is a member of this conversation
	members, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"conversation = {:conversation} && user = {:user}",
		"", 1, 0,
		map[string]interface{}{
			"conversation": conversationID,
			"user":         authUser.Id,
		},
	)
	if err != nil || len(members) == 0 {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	// Find the message
	messages, err := e.App.FindRecordsByFilter(
		"private_messages",
		"conversation_id = {:conversation_id} && message_id = {:message_id}",
		"", 1, 0,
		map[string]interface{}{
			"conversation_id": conversationID,
			"message_id":      messageID,
		},
	)
	if err != nil || len(messages) == 0 {
		return e.NotFoundError("Message not found", err)
	}
	messageRecord := messages[0]

	// Check if user is the sender or admin/owner
	if messageRecord.GetString("sender") != authUser.Id {
		// Check if user has admin privileges in this conversation
		membership := members[0]
		if membership.GetString("role") != "admin" && membership.GetString("role") != "owner" {
			return e.ForbiddenError("You can only delete your own messages", nil)
		}
	}

	// Check if message is already deleted
	if messageRecord.GetBool("deleted") {
		return e.BadRequestError("Message is already deleted", nil)
	}

	// Soft delete the message
	messageRecord.Set("deleted", true)
	messageRecord.Set("content", "[Message deleted]")
	messageRecord.Set("edited", false)

	if err := e.App.Save(messageRecord); err != nil {
		return e.InternalServerError("Failed to delete message", err)
	}

	return e.JSON(http.StatusOK, map[string]string{
		"message": "Message deleted successfully",
	})
}

// MarkMessagesAsRead marks messages as read for the user
// @Summary Mark messages as read
// @Description Mark all messages in a conversation as read for the authenticated user
// @Tags conversation-messages
// @Accept json
// @Produce json
// @Param id path string true "Conversation ID"
// @Success 200 {object} map[string]string
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/conversations/{id}/read [post]
func MarkMessagesAsRead(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	conversationID := e.Request.PathValue("id")
	if conversationID == "" {
		return e.BadRequestError("Conversation ID is required", nil)
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	// Check if user is a member of this conversation
	members, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"conversation = {:conversation} && user = {:user}",
		"", 1, 0,
		map[string]interface{}{
			"conversation": conversationID,
			"user":         authUser.Id,
		},
	)
	if err != nil || len(members) == 0 {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	// TODO: Implement read status tracking
	// For now, just return success
	return e.JSON(http.StatusOK, map[string]string{
		"message": "Messages marked as read",
	})
}

// Helper function to parse int64
func ParseInt64(s string) (int64, error) {
	var result int64
	for _, r := range s {
		if r < '0' || r > '9' {
			return 0, fmt.Errorf("invalid number")
		}
		result = result*10 + int64(r-'0')
	}
	return result, nil
}
