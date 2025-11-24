//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g . --output ../../docs"

package routes

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/pocketbase/pocketbase/core"
)

// SaveMessageRequest represents the request to save a message
// @description Request to save a message to the user's saved messages
type SaveMessageRequest struct {
	// MessageID is the unique identifier of the original message
	MessageID string `json:"messageId" example:"msg_123456"`
	// ChannelID is the ID of the channel where the message was sent
	ChannelID string `json:"channelId" example:"channel_789"`
	// Content is the message content
	Content string `json:"content" example:"This is an important message"`
	// MessageType indicates the type of message (text, image, file, system)
	MessageType string `json:"messageType" example:"text" enum:"text,image,file,system"`
	// OriginalTimestamp is when the original message was sent
	OriginalTimestamp string `json:"originalTimestamp" example:"2025-11-24T10:30:00Z"`
	// ChannelName is the name of the channel for display purposes
	ChannelName string `json:"channelName" example:"general"`
	// Sender is the nickname of the message sender
	Sender string `json:"sender" example:"John Doe"`
	// Tags are optional tags for categorizing saved messages
	Tags []string `json:"tags" example:"important,work"`
	// GroupID is optional group ID for organizing saved messages
	GroupID string `json:"groupId,omitempty"`
}

// SavedMessageResponse represents a saved message in the response
// @description Response containing saved message details
type SavedMessageResponse struct {
	// ID is the unique identifier of the saved message record
	ID string `json:"id" example:"saved_123"`
	// MessageID is the ID of the original message
	MessageID string `json:"messageId" example:"msg_123456"`
	// ChannelID is the ID of the channel where the message was sent
	ChannelID string `json:"channelId" example:"channel_789"`
	// Content is the message content
	Content string `json:"content" example:"This is an important message"`
	// MessageType indicates the type of message
	MessageType string `json:"messageType" example:"text"`
	// OriginalTimestamp is when the original message was sent
	OriginalTimestamp string `json:"originalTimestamp" example:"2025-11-24T10:30:00Z"`
	// ChannelName is the name of the channel for display
	ChannelName string `json:"channelName" example:"general"`
	// Sender is the nickname of the message sender
	Sender string `json:"sender" example:"John Doe"`
	// Tags are optional tags for categorizing saved messages
	Tags []string `json:"tags" example:"important,work"`
	// GroupID is optional group ID for organizing saved messages
	GroupID string `json:"groupId,omitempty"`
	// SavedAt is when the message was saved
	SavedAt string `json:"savedAt" example:"2025-11-24T10:35:00Z"`
	// Created is the creation timestamp of the saved record
	Created string `json:"created" example:"2025-11-24T10:35:00Z"`
	// Updated is the last update timestamp of the saved record
	Updated string `json:"updated" example:"2025-11-24T10:35:00Z"`
}

// SavedMessageGroup represents a group for organizing saved messages
// @description Response containing saved message group details
type SavedMessageGroup struct {
	// ID is the unique identifier of the group
	ID string `json:"id" example:"group_456"`
	// UserID is the user ID who owns this group
	UserID string `json:"user_id" example:"user_123"`
	// Name is the display name of the group
	Name string `json:"name" example:"Work Messages"`
	// Description is optional description of the group
	Description string `json:"description,omitempty" example:"Important work-related messages"`
	// Color is the color code for the group display
	Color string `json:"color,omitempty" example:"#3b82f6"`
	// MessageCount is the number of messages in this group
	MessageCount int `json:"message_count" example:"25"`
	// Created is the creation timestamp of the group
	Created string `json:"created" example:"2025-11-24T10:00:00Z"`
	// Updated is the last update timestamp of the group
	Updated string `json:"updated" example:"2025-11-24T10:00:00Z"`
}

// RegisterSavedMessagesRoutes registers all saved messages related routes
// @title Saved Messages API
// @description API endpoints for managing user saved messages
// @version 1.0
// @host localhost:8090
// @BasePath /api
// @securityDefinitions.apikey ApiKeyAuth
// @in header
// @name X-Pubkey
// @name X-Signature
// @name X-Timestamp
func RegisterSavedMessagesRoutes(se *core.ServeEvent) {
	// Save a message
	// @Summary Save a message
	// @Description Save a message to the user's saved messages collection
	// @Tags Saved Messages
	// @Accept json
	// @Produce json
	// @Param request body SaveMessageRequest true "Save message request"
	// @Security ApiKeyAuth
	// @Success 200 {object} map[string]interface{} "Message saved successfully"
	// @Failure 400 {object} map[string]string "Bad request"
	// @Failure 401 {object} map[string]string "Unauthorized"
	// @Failure 409 {object} map[string]string "Message already saved"
	// @Failure 500 {object} map[string]string "Internal server error"
	// @Router /api/messages/save [post]
	se.Router.POST("/api/messages/save", func(e *core.RequestEvent) error {
		return SaveMessage(e)
	})

	// Get saved messages for user
	// @Summary Get saved messages
	// @Description Get paginated list of saved messages for the authenticated user with filtering and search
	// @Tags Saved Messages
	// @Accept json
	// @Produce json
	// @Param group_id query string false "Filter by group ID"
	// @Param message_type query string false "Filter by message type (text, image, file, system)"
	// @Param search query string false "Search in content, channel name, or sender"
	// @Param date_range query string false "Filter by date range (today, week, month)"
	// @Param sort_by query string false "Sort by field (date, content)"
	// @Param limit query int false "Maximum number of results (default: 100, max: 1000)"
	// @Param offset query int false "Number of results to skip (default: 0)"
	// @Security ApiKeyAuth
	// @Success 200 {object} map[string]interface{} "Saved messages retrieved successfully"
	// @Failure 401 {object} map[string]string "Unauthorized"
	// @Failure 500 {object} map[string]string "Internal server error"
	// @Router /api/messages/saved [get]
	se.Router.GET("/api/messages/saved", func(e *core.RequestEvent) error {
		return GetSavedMessages(e)
	})

	// Delete saved message
	// @Summary Delete saved message
	// @Description Delete a saved message by ID (only the owner can delete their saved messages)
	// @Tags Saved Messages
	// @Accept json
	// @Produce json
	// @Param id path string true "Saved message ID"
	// @Security ApiKeyAuth
	// @Success 200 {object} map[string]interface{} "Saved message deleted successfully"
	// @Failure 400 {object} map[string]string "Bad request"
	// @Failure 401 {object} map[string]string "Unauthorized"
	// @Failure 403 {object} map[string]string "Forbidden"
	// @Failure 404 {object} map[string]string "Saved message not found"
	// @Failure 500 {object} map[string]string "Internal server error"
	// @Router /api/messages/saved/{id} [delete]
	se.Router.DELETE("/api/messages/saved/{id}", func(e *core.RequestEvent) error {
		return DeleteSavedMessage(e)
	})

	// Get saved message groups
	// @Summary Get saved message groups
	// @Description Get all saved message groups for the authenticated user
	// @Tags Saved Messages
	// @Accept json
	// @Produce json
	// @Security ApiKeyAuth
	// @Success 200 {object} map[string]interface{} "Saved message groups retrieved successfully"
	// @Failure 401 {object} map[string]string "Unauthorized"
	// @Failure 500 {object} map[string]string "Internal server error"
	// @Router /api/messages/saved/groups [get]
	se.Router.GET("/api/messages/saved/groups", func(e *core.RequestEvent) error {
		return GetSavedMessageGroups(e)
	})

	// Create saved message group
	// @Summary Create saved message group
	// @Description Create a new group for organizing saved messages
	// @Tags Saved Messages
	// @Accept json
	// @Produce json
	// @Param request body object{name=string description=string color=string} true "Create group request"
	// @Security ApiKeyAuth
	// @Success 200 {object} map[string]interface{} "Group created successfully"
	// @Failure 400 {object} map[string]string "Bad request"
	// @Failure 401 {object} map[string]string "Unauthorized"
	// @Failure 409 {object} map[string]string "Group with this name already exists"
	// @Failure 500 {object} map[string]string "Internal server error"
	// @Router /api/messages/saved/groups [post]
	se.Router.POST("/api/messages/saved/groups", func(e *core.RequestEvent) error {
		return CreateSavedMessageGroup(e)
	})
}

// SaveMessage handles saving a message to the user's saved messages collection
func SaveMessage(e *core.RequestEvent) error {
	// Authenticate user - use VerifySignature to verify the request
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return e.UnauthorizedError("Authentication failed", err)
	}

	var req SaveMessageRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid JSON", err)
	}

	// Validate required fields
	if req.MessageID == "" || req.ChannelID == "" || req.Content == "" || req.MessageType == "" || req.OriginalTimestamp == "" || req.ChannelName == "" || req.Sender == "" {
		return e.BadRequestError("Missing required fields", nil)
	}

	// Validate message type
	validTypes := map[string]bool{"text": true, "image": true, "file": true, "system": true}
	if !validTypes[req.MessageType] {
		return e.BadRequestError("Invalid message type", nil)
	}

	// Check if message already saved by this user
	existing, err := e.App.FindFirstRecordByData("saved_messages", "user_id = {:user_id} AND message_id = {:message_id}", map[string]interface{}{
		"user_id":    user.Id,
		"message_id": req.MessageID,
	})

	if err == nil && existing != nil {
		return e.BadRequestError("Message already saved", nil)
	}

	// Create saved message record
	collection, err := e.App.FindCollectionByNameOrId("saved_messages")
	if err != nil {
		return e.InternalServerError("Failed to find saved_messages collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("user_id", user.Id)
	record.Set("message_id", req.MessageID)
	record.Set("channel_id", req.ChannelID)
	record.Set("content", req.Content)
	record.Set("message_type", req.MessageType)
	record.Set("original_timestamp", req.OriginalTimestamp)
	record.Set("channel_name", req.ChannelName)
	record.Set("sender", req.Sender)
	record.Set("tags", req.Tags)
	if req.GroupID != "" {
		record.Set("group_id", req.GroupID)
	}

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to save message", err)
	}

	// Send NATS update
	if nc := e.App.Store().Get("nats_connection"); nc != nil {
		if natsConn, ok := nc.(interface{ Publish(subject string, data []byte) error }); ok {
			message := map[string]interface{}{
				"type":    "saved",
				"message": SavedMessageResponse{
					ID:                record.Id,
					MessageID:         req.MessageID,
					ChannelID:         req.ChannelID,
					Content:           req.Content,
					MessageType:       req.MessageType,
					OriginalTimestamp: req.OriginalTimestamp,
					ChannelName:       req.ChannelName,
					Sender:            req.Sender,
					Tags:              req.Tags,
					GroupID:           req.GroupID,
					SavedAt:           record.GetString("saved_at"),
					Created:           record.GetString("created"),
					Updated:           record.GetString("updated"),
				},
			}

			if data, err := json.Marshal(message); err == nil {
				natsConn.Publish("saved-messages.updates", data)
			}
		}
	}

	response := map[string]interface{}{
		"success": true,
		"message": "Message saved successfully",
		"data": SavedMessageResponse{
			ID:                record.Id,
			MessageID:         req.MessageID,
			ChannelID:         req.ChannelID,
			Content:           req.Content,
			MessageType:       req.MessageType,
			OriginalTimestamp: req.OriginalTimestamp,
			ChannelName:       req.ChannelName,
			Sender:            req.Sender,
			Tags:              req.Tags,
			GroupID:           req.GroupID,
			SavedAt:           record.GetString("saved_at"),
			Created:           record.GetString("created"),
			Updated:           record.GetString("updated"),
		},
	}

	return e.JSON(http.StatusOK, response)
}

// GetSavedMessages returns paginated list of saved messages for the authenticated user
func GetSavedMessages(e *core.RequestEvent) error {
	// Authenticate user - use VerifySignature to verify the request
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return e.UnauthorizedError("Authentication failed", err)
	}

	// Parse query parameters
	groupID := e.Request.URL.Query().Get("group_id")
	messageType := e.Request.URL.Query().Get("message_type")
	search := e.Request.URL.Query().Get("search")
	dateRange := e.Request.URL.Query().Get("date_range")
	sortBy := e.Request.URL.Query().Get("sort_by") // date or content
	limit := e.Request.URL.Query().Get("limit")
	offset := e.Request.URL.Query().Get("offset")

	// Build filter
	filter := "user_id = {:user_id}"
	params := map[string]interface{}{
		"user_id": user.Id,
	}

	if groupID != "" {
		filter += " AND group_id = {:group_id}"
		params["group_id"] = groupID
	}

	if messageType != "" && messageType != "all" {
		filter += " AND message_type = {:message_type}"
		params["message_type"] = messageType
	}

	if search != "" {
		filter += " AND (content LIKE {:search} OR channel_name LIKE {:search} OR sender LIKE {:search})"
		params["search"] = "%" + search + "%"
	}

	if dateRange != "" && dateRange != "all" {
		now := time.Now()
		var cutoff time.Time

		switch dateRange {
		case "today":
			cutoff = time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		case "week":
			cutoff = now.AddDate(0, 0, -7)
		case "month":
			cutoff = now.AddDate(0, 0, -30)
		}

		if !cutoff.IsZero() {
			filter += " AND saved_at >= {:cutoff}"
			params["cutoff"] = cutoff.Format(time.RFC3339)
		}
	}

	// Set sorting
	sort := "-saved_at" // Default: newest first
	if sortBy == "content" {
		sort = "content"
	}

	// Set pagination
	limitInt := 100 // Default limit
	offsetInt := 0

	if limit != "" {
		if l, err := strconv.Atoi(limit); err == nil && l > 0 && l <= 1000 {
			limitInt = l
		}
	}

	if offset != "" {
		if o, err := strconv.Atoi(offset); err == nil && o >= 0 {
			offsetInt = o
		}
	}

	// Query database
	records, err := e.App.FindRecordsByFilter("saved_messages", filter, sort, limitInt, offsetInt, params)
	if err != nil {
		return e.InternalServerError("Failed to fetch saved messages", err)
	}

	// Convert to response format
	messages := make([]SavedMessageResponse, len(records))
	for i, record := range records {
		tags := []string{}
		if tagsData := record.Get("tags"); tagsData != nil {
			if tagsArray, ok := tagsData.([]interface{}); ok {
				for _, tag := range tagsArray {
					if tagStr, ok := tag.(string); ok {
						tags = append(tags, tagStr)
					}
				}
			}
		}

		messages[i] = SavedMessageResponse{
			ID:                record.Id,
			MessageID:         record.GetString("message_id"),
			ChannelID:         record.GetString("channel_id"),
			Content:           record.GetString("content"),
			MessageType:       record.GetString("message_type"),
			OriginalTimestamp: record.GetString("original_timestamp"),
			ChannelName:       record.GetString("channel_name"),
			Sender:            record.GetString("sender"),
			Tags:              tags,
			GroupID:           record.GetString("group_id"),
			SavedAt:           record.GetString("saved_at"),
			Created:           record.GetString("created"),
			Updated:           record.GetString("updated"),
		}
	}

	// Get total count
	totalRecords, err := e.App.CountRecords("saved_messages")
	if err != nil {
		log.Printf("Error counting saved messages: %v", err)
	}

	response := map[string]interface{}{
		"success": true,
		"data": map[string]interface{}{
			"messages": messages,
			"total":    totalRecords,
			"limit":    limitInt,
			"offset":   offsetInt,
		},
	}

	return e.JSON(http.StatusOK, response)
}

// DeleteSavedMessage deletes a saved message by ID
func DeleteSavedMessage(e *core.RequestEvent) error {
	// Authenticate user - use VerifySignature to verify the request
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return e.UnauthorizedError("Authentication failed", err)
	}

	savedMessageID := e.Request.PathValue("id")
	if savedMessageID == "" {
		return e.BadRequestError("Missing saved message ID", nil)
	}

	// Find the saved message
	record, err := e.App.FindRecordById("saved_messages", savedMessageID)
	if err != nil {
		return e.NotFoundError("Saved message not found", nil)
	}

	// Check ownership
	if record.GetString("user_id") != user.Id {
		return e.ForbiddenError("Not authorized to delete this saved message", nil)
	}

	// Store message ID before deletion
	messageID := record.GetString("message_id")

	// Delete the record
	if err := e.App.Delete(record); err != nil {
		return e.InternalServerError("Failed to delete saved message", err)
	}

	// Send NATS update
	if nc := e.App.Store().Get("nats_connection"); nc != nil {
		if natsConn, ok := nc.(interface{ Publish(subject string, data []byte) error }); ok {
			message := map[string]interface{}{
				"type":      "deleted",
				"messageId": messageID,
			}

			if data, err := json.Marshal(message); err == nil {
				natsConn.Publish("saved-messages.updates", data)
			}
		}
	}

	response := map[string]interface{}{
		"success": true,
		"message": "Saved message deleted successfully",
	}

	return e.JSON(http.StatusOK, response)
}

// GetSavedMessageGroups returns all saved message groups for the authenticated user
func GetSavedMessageGroups(e *core.RequestEvent) error {
	// Authenticate user - use VerifySignature to verify the request
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return e.UnauthorizedError("Authentication failed", err)
	}

	// Query database
	records, err := e.App.FindRecordsByFilter("saved_message_groups", "user_id = {:user_id}", "created", 100, 0, map[string]interface{}{
		"user_id": user.Id,
	})
	if err != nil {
		return e.InternalServerError("Failed to fetch saved message groups", err)
	}

	// Convert to response format
	groups := make([]SavedMessageGroup, len(records))
	for i, record := range records {
		groups[i] = SavedMessageGroup{
			ID:           record.Id,
			UserID:       record.GetString("user_id"),
			Name:         record.GetString("name"),
			Description:  record.GetString("description"),
			Color:        record.GetString("color"),
			MessageCount: record.GetInt("message_count"),
			Created:      record.GetString("created"),
			Updated:      record.GetString("updated"),
		}
	}

	response := map[string]interface{}{
		"success": true,
		"data":    groups,
	}

	return e.JSON(http.StatusOK, response)
}

// CreateSavedMessageGroup creates a new group for organizing saved messages
func CreateSavedMessageGroup(e *core.RequestEvent) error {
	// Authenticate user - use VerifySignature to verify the request
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return e.UnauthorizedError("Authentication failed", err)
	}

	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Color       string `json:"color"`
	}

	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid JSON", err)
	}

	// Validate required fields
	if req.Name == "" {
		return e.BadRequestError("Group name is required", nil)
	}

	// Check if group name already exists for this user
	existing, err := e.App.FindFirstRecordByData("saved_message_groups", "user_id = {:user_id} AND name = {:name}", map[string]interface{}{
		"user_id": user.Id,
		"name":    req.Name,
	})

	if err == nil && existing != nil {
		return e.BadRequestError("Group with this name already exists", nil)
	}

	// Create group record
	collection, err := e.App.FindCollectionByNameOrId("saved_message_groups")
	if err != nil {
		return e.InternalServerError("Failed to find saved_message_groups collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("user_id", user.Id)
	record.Set("name", req.Name)
	record.Set("description", req.Description)
	record.Set("color", req.Color)
	record.Set("message_count", 0)

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to create saved message group", err)
	}

	response := map[string]interface{}{
		"success": true,
		"message": "Group created successfully",
		"data": SavedMessageGroup{
			ID:           record.Id,
			UserID:       user.Id,
			Name:         req.Name,
			Description:  req.Description,
			Color:        req.Color,
			MessageCount: 0,
			Created:      record.GetString("created"),
			Updated:      record.GetString("updated"),
		},
	}

	return e.JSON(http.StatusOK, response)
}