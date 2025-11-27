package routes

import (
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/apis"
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
	log.Printf("[API] SendChannelMessage called: %s %s", e.Request.Method, e.Request.URL.Path)

	// Verify authentication
	if err := auth.VerifySignature(e.App)(e); err != nil {
		log.Printf("[API] Authentication failed: %v", err)
		return err
	}

	log.Printf("[API] Authentication passed")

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

	// Enhanced permission checking (includes group-specific logic)
	log.Printf("[API] Checking send permissions for channel %s, user %v", channel.Id, userRecord != nil)
	if err := checkChannelSendPermissions(e, channel, userRecord); err != nil {
		log.Printf("[API] Send permissions failed: %v", err)
		return err
	}
	log.Printf("[API] Send permissions passed")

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

	log.Printf("[API] Publishing message to NATS: ID=%s, Channel=%s, Content=%.50s", msg.ID, msg.Channel, msg.Content)
	// Use new naming convention for logging
	var subject string
	if strings.HasPrefix(msg.Channel, "conv_") || strings.HasPrefix(msg.Channel, "dm_") {
		subject = fmt.Sprintf("conversation.%s", msg.Channel)
	} else {
		subject = fmt.Sprintf("public-channel.%s", msg.Channel)
	}
	log.Printf("[API] NATS Subject: %s", subject)
	log.Printf("[API] NATS Manager Connected: %v", natsManager != nil)

	// Check NATS manager connection status
	if natsManager == nil {
		log.Printf("[API] ERROR: NATS manager is nil!")
		return e.InternalServerError("NATS manager not initialized", nil)
	}

	// Publish to NATS
	if err := natsManager.PublishMessage(msg); err != nil {
		log.Printf("[API] Failed to publish message to NATS: %v", err)
		log.Printf("[API] Error details: %+v", err)
		return e.BadRequestError("Failed to send message", err)
	}

	log.Printf("[API] Successfully published message to NATS subject: %s", subject)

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

	// For group channels, user must be a member
	if channel.GetString("type") == "group" {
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

		return nil
	}

	// Check allowed_senders setting for non-group channels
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

// GetChannelHistory retrieves message history for a channel
// @Summary Get channel message history
// @Description Retrieves paginated message history for a channel with optional filtering
// @Tags channel-messages
// @Produce json
// @Param channelId path string true "Channel ID"
// @Param page query int false "Page number (default: 1)" example(1)
// @Param per_page query int false "Messages per page (default: 50, max: 200)" example(50)
// @Param before query string false "Get messages before this timestamp (ISO 8601)" example("2024-01-01T00:00:00Z")
// @Param after query string false "Get messages after this timestamp (ISO 8601)" example("2024-01-01T00:00:00Z")
// @Param search query string false "Search term to filter messages"
// @Param message_type query string false "Filter by message type (text, image, file, system)"
// @Param sender query string false "Filter by sender nickname or pubkey"
// @Success 200 {object} map[string]interface{} "Messages retrieved successfully"
// @Failure 400 {object} apis.ErrorResponse
// @Failure 401 {object} apis.ErrorResponse
// @Failure 404 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/channels/{channelId}/history [get]
func GetChannelHistory(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	channelId := e.Request.PathValue("channelId")
	if channelId == "" {
		return apis.NewBadRequestError("Channel ID is required", nil)
	}

	// Verify channel exists and user has access
	channel, err := e.App.FindRecordById("channels", channelId)
	if err != nil {
		return apis.NewNotFoundError("Channel not found", err)
	}

	// Check if user has read permissions for the channel
	if err := checkChannelReadPermissions(e, channel, user); err != nil {
		return err
	}

	// Parse query parameters
	query := e.Request.URL.Query()

	// Pagination parameters
	page := 1
	if pageStr := query.Get("page"); pageStr != "" {
		if p, err := strconv.Atoi(pageStr); err == nil && p > 0 {
			page = p
		}
	}

	perPage := 50
	if perPageStr := query.Get("per_page"); perPageStr != "" {
		if p, err := strconv.Atoi(perPageStr); err == nil && p > 0 && p <= 200 {
			perPage = p
		}
	}

	// Filter parameters
	before := query.Get("before")
	after := query.Get("after")
	search := query.Get("search")
	messageType := query.Get("message_type")
	sender := query.Get("sender")

	// Build filter conditions
	filter := "channel = {:channelId}"
	params := map[string]interface{}{
		"channelId": channelId,
	}

	// Add time range filters
	if before != "" {
		if beforeTime, err := time.Parse(time.RFC3339, before); err == nil {
			filter += " && timestamp < {:before}"
			params["before"] = beforeTime
		}
	}

	if after != "" {
		if afterTime, err := time.Parse(time.RFC3339, after); err == nil {
			filter += " && timestamp > {:after}"
			params["after"] = afterTime
		}
	}

	// Add other filters
	if search != "" {
		filter += " && (content ~ {:search} || sender_nickname ~ {:search})"
		params["search"] = search
	}

	if messageType != "" {
		filter += " && message_type = {:messageType}"
		params["messageType"] = messageType
	}

	if sender != "" {
		filter += " && (sender_nickname ~ {:sender} || sender_pubkey = {:sender})"
		params["sender"] = sender
	}

	// Calculate offset
	offset := (page - 1) * perPage

	// Query messages
	records, err := e.App.FindRecordsByFilter(
		"channel_messages",
		filter,
		"-timestamp", // Order by timestamp descending (newest first)
		perPage,
		offset,
		params,
	)
	if err != nil {
		return apis.NewInternalServerError("Failed to fetch messages", err)
	}

	// Get total count for pagination
	totalRecords, err := e.App.FindRecordsByFilter(
		"channel_messages",
		filter,
		"",
		0,
		0,
		params,
	)
	if err != nil {
		log.Printf("[ChannelMessages] Warning: Failed to count messages: %v", err)
		totalRecords = []*core.Record{}
	}

	// Convert to response format
	messages := make([]map[string]interface{}, len(records))
	for i, record := range records {
		messages[i] = map[string]interface{}{
			"id":             record.Id,
			"message_id":     record.GetString("message_id"),
			"content":        record.GetString("content"),
			"message_type":   record.GetString("message_type"),
			"sender_nickname": record.GetString("sender_nickname"),
			"sender_pubkey":  record.GetString("sender_pubkey"),
			"timestamp":      record.GetDateTime("timestamp").Time().Format(time.RFC3339),
			"signature":      record.GetString("signature"),
			"reply_to":       record.GetString("reply_to"),
			"created":        record.GetString("created"),
		}

		// Add sender ID if available
		if senderId := record.GetString("sender_id"); senderId != "" {
			messages[i]["sender_id"] = senderId
		}

		// Add channel info
		messages[i]["channel"] = map[string]interface{}{
			"id":   channelId,
			"name": channel.GetString("name"),
		}
	}

	totalPages := (len(totalRecords) + perPage - 1) / perPage

	response := map[string]interface{}{
		"messages": messages,
		"pagination": map[string]interface{}{
			"page":        page,
			"per_page":    perPage,
			"total":       len(totalRecords),
			"total_pages": totalPages,
			"has_next":    page < totalPages,
			"has_prev":    page > 1,
		},
		"channel": map[string]interface{}{
			"id":                channelId,
			"name":              channel.GetString("name"),
			"description":       channel.GetString("description"),
			"persist_messages":  channel.GetBool("persist_messages"),
			"message_count":     channel.GetInt("message_count"),
		},
	}

	return e.JSON(http.StatusOK, response)
}

// SearchChannelMessages searches for messages across all channels the user has access to
// @Summary Search channel messages
// @Description Searches for messages across all accessible channels with pagination
// @Tags channel-messages
// @Produce json
// @Param q query string true "Search query"
// @Param page query int false "Page number (default: 1)" example(1)
// @Param per_page query int false "Messages per page (default: 50, max: 200)" example(50)
// @Param message_type query string false "Filter by message type (text, image, file, system)"
// @Param before query string false "Get messages before this timestamp (ISO 8601)" example("2024-01-01T00:00:00Z")
// @Param after query string false "Get messages after this timestamp (ISO 8601)" example("2024-01-01T00:00:00Z")
// @Success 200 {object} map[string]interface{} "Search results retrieved successfully"
// @Failure 400 {object} apis.ErrorResponse
// @Failure 401 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/messages/search [get]
func SearchChannelMessages(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Parse query parameters
	query := e.Request.URL.Query()
	searchQuery := query.Get("q")
	if searchQuery == "" {
		return apis.NewBadRequestError("Search query is required", nil)
	}

	// Pagination parameters
	page := 1
	if pageStr := query.Get("page"); pageStr != "" {
		if p, err := strconv.Atoi(pageStr); err == nil && p > 0 {
			page = p
		}
	}

	perPage := 50
	if perPageStr := query.Get("per_page"); perPageStr != "" {
		if p, err := strconv.Atoi(perPageStr); err == nil && p > 0 && p <= 200 {
			perPage = p
		}
	}

	// Filter parameters
	messageType := query.Get("message_type")
	before := query.Get("before")
	after := query.Get("after")

	// Get all channels the user has access to
	accessibleChannels, err := getAccessibleChannels(e, user)
	if err != nil {
		return apis.NewInternalServerError("Failed to get accessible channels", err)
	}

	if len(accessibleChannels) == 0 {
		// User has access to no channels, return empty result
		response := map[string]interface{}{
			"messages": []map[string]interface{}{},
			"pagination": map[string]interface{}{
				"page":        page,
				"per_page":    perPage,
				"total":       0,
				"total_pages": 0,
				"has_next":    false,
				"has_prev":    false,
			},
			"query": searchQuery,
		}
		return e.JSON(http.StatusOK, response)
	}

	// Build filter conditions
	filter := "(content ~ {:search} || sender_nickname ~ {:search})"
	params := map[string]interface{}{
		"search": searchQuery,
	}

	// Add channel filter
	channelIds := make([]string, len(accessibleChannels))
	for i, ch := range accessibleChannels {
		channelIds[i] = "'" + ch.Id + "'"
	}
	filter += " && channel in (" + strings.Join(channelIds, ",") + ")"

	// Add other filters
	if messageType != "" {
		filter += " && message_type = {:messageType}"
		params["messageType"] = messageType
	}

	if before != "" {
		if beforeTime, err := time.Parse(time.RFC3339, before); err == nil {
			filter += " && timestamp < {:before}"
			params["before"] = beforeTime
		}
	}

	if after != "" {
		if afterTime, err := time.Parse(time.RFC3339, after); err == nil {
			filter += " && timestamp > {:after}"
			params["after"] = afterTime
		}
	}

	// Calculate offset
	offset := (page - 1) * perPage

	// Search messages
	records, err := e.App.FindRecordsByFilter(
		"channel_messages",
		filter,
		"-timestamp", // Order by timestamp descending (newest first)
		perPage,
		offset,
		params,
	)
	if err != nil {
		return apis.NewInternalServerError("Failed to search messages", err)
	}

	// Get total count
	totalRecords, err := e.App.FindRecordsByFilter(
		"channel_messages",
		filter,
		"",
		0,
		0,
		params,
	)
	if err != nil {
		log.Printf("[ChannelMessages] Warning: Failed to count search results: %v", err)
		totalRecords = []*core.Record{}
	}

	// Create channel lookup map
	channelMap := make(map[string]*core.Record)
	for _, ch := range accessibleChannels {
		channelMap[ch.Id] = ch
	}

	// Convert to response format
	messages := make([]map[string]interface{}, len(records))
	for i, record := range records {
		channelId := record.GetString("channel")
		channel := channelMap[channelId]

		messages[i] = map[string]interface{}{
			"id":             record.Id,
			"message_id":     record.GetString("message_id"),
			"content":        record.GetString("content"),
			"message_type":   record.GetString("message_type"),
			"sender_nickname": record.GetString("sender_nickname"),
			"sender_pubkey":  record.GetString("sender_pubkey"),
			"timestamp":      record.GetDateTime("timestamp").Time().Format(time.RFC3339),
			"signature":      record.GetString("signature"),
			"reply_to":       record.GetString("reply_to"),
			"created":        record.GetString("created"),
		}

		// Add sender ID if available
		if senderId := record.GetString("sender_id"); senderId != "" {
			messages[i]["sender_id"] = senderId
		}

		// Add channel info
		if channel != nil {
			messages[i]["channel"] = map[string]interface{}{
				"id":   channelId,
				"name": channel.GetString("name"),
			}
		}
	}

	totalPages := (len(totalRecords) + perPage - 1) / perPage

	response := map[string]interface{}{
		"messages": messages,
		"pagination": map[string]interface{}{
			"page":        page,
			"per_page":    perPage,
			"total":       len(totalRecords),
			"total_pages": totalPages,
			"has_next":    page < totalPages,
			"has_prev":    page > 1,
		},
		"query": searchQuery,
	}

	return e.JSON(http.StatusOK, response)
}

// Helper functions

// checkChannelReadPermissions checks if user can read messages from the channel
func checkChannelReadPermissions(e *core.RequestEvent, channel *core.Record, userRecord *core.Record) error {
	// Check if channel is public (using is_private field)
	if !channel.GetBool("is_private") {
		return nil
	}

	// Private channels require authentication
	if userRecord == nil {
		return apis.NewForbiddenError("Authentication required to access this channel", nil)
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
		return apis.NewForbiddenError("Channel membership required to access this channel", nil)
	}

	return nil
}

// getAccessibleChannels returns all channels the user has access to
func getAccessibleChannels(e *core.RequestEvent, userRecord *core.Record) ([]*core.Record, error) {
	var accessibleChannels []*core.Record

	// Get all public channels
	publicChannels, err := e.App.FindRecordsByFilter(
		"channels",
		"visibility = 'public'",
		"",
		0,
		0,
		nil,
	)
	if err != nil {
		return nil, err
	}
	accessibleChannels = append(accessibleChannels, publicChannels...)

	// If user is authenticated, get private channels they're a member of
	if userRecord != nil {
		// Get user's channel memberships
		memberRecords, err := e.App.FindRecordsByFilter(
			"channel_members",
			"user = {:userId}",
			"",
			0,
			0,
			map[string]interface{}{
				"userId": userRecord.Id,
			},
		)
		if err != nil {
			return nil, err
		}

		// Get the corresponding channels
		for _, member := range memberRecords {
			channelId := member.GetString("channel")
			channel, err := e.App.FindRecordById("channels", channelId)
			if err == nil {
				accessibleChannels = append(accessibleChannels, channel)
			}
		}
	}

	return accessibleChannels, nil
}

// RegisterChannelMessageRoutes registers all channel message related routes
func RegisterChannelMessageRoutes(se *core.ServeEvent) {
	// New RESTful routes for channel messages
	se.Router.GET("/api/channels/{channelId}/history", GetChannelHistory)
	se.Router.GET("/api/messages/search", SearchChannelMessages)
}