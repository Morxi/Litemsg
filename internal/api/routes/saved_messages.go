//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g . --output ../../docs"

package routes

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

// SaveMessageRequest represents the request to create or update a saved message (rich text note)
// @description Request to create or update a saved message (rich text note)
type SaveMessageRequest struct {
	// Title is the note title (optional, can be auto-generated from content)
	Title string `json:"title,omitempty"`
	// Content is the rich text content (required)
	Content string `json:"content" example:"This is an important message with **bold** text"`
	// ContentType is the content type: "text", "markdown", or "html"
	ContentType string `json:"contentType" example:"text" enum:"text,markdown,html"`
	// Category is a simple categorization (e.g., "work", "personal", "important")
	Category string `json:"category,omitempty"`
	// Tags are comma-separated tags for better organization
	Tags string `json:"tags,omitempty"`
	// Folder is an optional folder organization
	Folder string `json:"folder,omitempty"`
	// SourceInfo is optional JSON object with original message information
	SourceInfo map[string]interface{} `json:"sourceInfo,omitempty"`
}

// SavedMessageResponse represents a saved message (rich text note) in the response
// @description Response containing saved message details
type SavedMessageResponse struct {
	// ID is the unique identifier of the saved message record
	ID string `json:"id" example:"saved_123"`
	// UserID is the user who owns this saved message
	UserID string `json:"userId" example:"user_456"`
	// Title is the note title
	Title string `json:"title" example:"Important Meeting Notes"`
	// Content is the rich text content
	Content string `json:"content" example:"This is an important message with **bold** text"`
	// ContentType is the content type: "text", "markdown", or "html"
	ContentType string `json:"contentType" example:"text"`
	// Category is a simple categorization
	Category string `json:"category,omitempty"`
	// Tags are comma-separated tags for better organization
	Tags string `json:"tags,omitempty"`
	// Folder is an optional folder organization
	Folder string `json:"folder,omitempty"`
	// SourceInfo is optional JSON object with original message information
	SourceInfo map[string]interface{} `json:"sourceInfo,omitempty"`
	// Created is the creation timestamp of the saved record
	Created string `json:"created" example:"2025-11-24T10:35:00Z"`
	// Updated is the last update timestamp of the saved record
	Updated string `json:"updated" example:"2025-11-24T10:35:00Z"`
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
	// @Failure 500 {object} map[string]string "Internal server error"
	// @Router /api/messages/save [post]
	se.Router.POST("/api/messages/save", func(e *core.RequestEvent) error {
		return SaveMessage(e)
	})

	// Get saved messages
	// @Summary Get saved messages
	// @Description Get paginated list of saved messages with filtering and search
	// @Tags Saved Messages
	// @Accept json
	// @Produce json
	// @Param category query string false "Filter by category (work, personal, important)"
		// @Param folder query string false "Filter by folder"
	// @Param tags query string false "Filter by tags"
	// @Param search query string false "Search in title and content"
	// @Param sort_by query string false "Sort by field (updated, created, title, category)"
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
}

// SaveMessage handles creating or updating a saved message (rich text note)
func SaveMessage(e *core.RequestEvent) error {
	// Authenticate user - use VerifySignature to verify the request
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	var req SaveMessageRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid JSON", err)
	}

	// Validate required fields
	if req.Content == "" || req.ContentType == "" {
		return e.BadRequestError("Missing required fields: content and contentType are required", nil)
	}

	// Validate content type
	validTypes := map[string]bool{"text": true, "markdown": true, "html": true}
	if !validTypes[req.ContentType] {
		return e.BadRequestError("Invalid content type. Must be 'text', 'markdown', or 'html'", nil)
	}

	// Get user ID from authentication - always use pubkey for consistency
	userID := ""
	if pubkey := e.Request.Header.Get("X-Pubkey"); pubkey != "" {
		userID = pubkey
	} else {
		return e.BadRequestError("Pubkey header is required for saved messages", nil)
	}

	// Generate title if not provided
	title := req.Title
	if title == "" {
		// Auto-generate title from content (first 50 characters)
		content := req.Content
		if len(content) > 50 {
			title = content[:50] + "..."
		} else {
			title = content
		}
		// Remove HTML tags for cleaner title
		if req.ContentType == "html" {
			// Simple HTML tag removal
			title = strings.ReplaceAll(title, "<br>", " ")
			title = strings.ReplaceAll(title, "</p>", " ")
			// Remove any remaining <...> patterns
			re := strings.NewReplacer(
				"<", "&lt;",
				">", "&gt;",
			)
			title = re.Replace(title)
		}
		// Clean up whitespace
		title = strings.TrimSpace(strings.Join(strings.Fields(title), " "))
	}

	// Create saved message record
	collection, err := e.App.FindCollectionByNameOrId("saved_messages")
	if err != nil {
		return e.InternalServerError("Failed to find saved_messages collection", err)
	}

	record := core.NewRecord(collection)
	record.Set("user_id", userID)
	record.Set("title", title)
	record.Set("content", req.Content)
	record.Set("content_type", req.ContentType)

	// Set optional fields
	if req.Category != "" {
		record.Set("category", req.Category)
	}
	if req.Tags != "" {
		record.Set("tags", req.Tags)
	}
	if req.Folder != "" {
		record.Set("folder", req.Folder)
	}
	if req.SourceInfo != nil {
		record.Set("source_info", req.SourceInfo)
	}

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to save message", err)
	}

	// Send NATS update via temporary channel
	if natsManager := getNATSManager(e.App); natsManager != nil && natsManager.IsConnected() {
		tempChannelManager := natsManager.GetTempChannelManager()
		if tempChannelManager != nil {
			// Try to get user's active session for temporary channel
			if kvManager := natsManager.GetKVManager(); kvManager != nil {
				if activeSession, err := kvManager.GetSessionsByUser(userID); err == nil && len(activeSession) > 0 {
					// Use the first active session
					session := activeSession[0]
					tempMessage := nats.TempChannelMessage{
						ID:        "saved_" + record.Id,
						ChannelID: session.SessionID,
						Content:   req.Content,
						Type:      "saved_message",
						Pubkey:    userID,
						Nickname:  "System",
						Timestamp: time.Now(),
						Metadata: map[string]interface{}{
							"action":      "saved",
							"messageId":   record.Id,
							"title":       title,
							"contentType": req.ContentType,
							"category":    req.Category,
							"folder":      req.Folder,
							"tags":        req.Tags,
						},
					}

					if err := tempChannelManager.SendMessage(session.SessionID, userID, tempMessage.Content, tempMessage.Type, tempMessage.Pubkey, tempMessage.Nickname, tempMessage.Metadata); err != nil {
						// Fallback to user's personal saved-messages channel if temp channel fails
						log.Printf("[SavedMessages] Warning: Failed to send via temp channel, falling back to global: %v", err)
						sendGlobalNATSUpdate(natsManager, userID, "saved", SavedMessageResponse{
							ID:                record.Id,
							UserID:            userID,
							Title:             title,
							Content:           req.Content,
							ContentType:       req.ContentType,
							Category:          req.Category,
							Tags:              req.Tags,
							Folder:            req.Folder,
							SourceInfo:        req.SourceInfo,
							Created:           record.GetString("created"),
							Updated:           record.GetString("updated"),
						})
					}
				} else {
					// No active session, use global channel
					sendGlobalNATSUpdate(natsManager, userID, "saved", SavedMessageResponse{
						ID:                record.Id,
						UserID:            userID,
						Title:             title,
						Content:           req.Content,
						ContentType:       req.ContentType,
						Category:          req.Category,
						Tags:              req.Tags,
						Folder:            req.Folder,
						SourceInfo:        req.SourceInfo,
						Created:           record.GetString("created"),
						Updated:           record.GetString("updated"),
					})
				}
			} else {
				// KV manager not available, use global channel
				sendGlobalNATSUpdate(natsManager, userID, "saved", SavedMessageResponse{
					ID:                record.Id,
					UserID:            userID,
					Title:             title,
					Content:           req.Content,
					ContentType:       req.ContentType,
					Category:          req.Category,
					Tags:              req.Tags,
					Folder:            req.Folder,
					SourceInfo:        req.SourceInfo,
					Created:           record.GetString("created"),
					Updated:           record.GetString("updated"),
				})
			}
		}
	}

	response := map[string]interface{}{
		"success": true,
		"message": "Message saved successfully",
		"data": SavedMessageResponse{
			ID:                record.Id,
			UserID:            userID,
			Title:             title,
			Content:           req.Content,
			ContentType:       req.ContentType,
			Category:          req.Category,
			Tags:              req.Tags,
			Folder:            req.Folder,
			SourceInfo:        req.SourceInfo,
			Created:           record.GetString("created"),
			Updated:           record.GetString("updated"),
		},
	}

	return e.JSON(http.StatusOK, response)
}

// GetSavedMessages returns paginated list of saved messages
func GetSavedMessages(e *core.RequestEvent) error {
	// Authenticate user - use VerifySignature to verify the request
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get user ID from authentication - always use pubkey for consistency
	userID := ""
	if pubkey := e.Request.Header.Get("X-Pubkey"); pubkey != "" {
		userID = pubkey
	} else {
		return e.BadRequestError("Pubkey header is required for saved messages", nil)
	}

	// Parse query parameters
	category := e.Request.URL.Query().Get("category")
	folder := e.Request.URL.Query().Get("folder")
	tags := e.Request.URL.Query().Get("tags")
	search := e.Request.URL.Query().Get("search")
	sortBy := e.Request.URL.Query().Get("sort_by")
	limit := e.Request.URL.Query().Get("limit")
	offset := e.Request.URL.Query().Get("offset")

	// Build filter with user isolation
	filter := "user_id = {:user_id}"
	params := map[string]interface{}{
		"user_id": userID,
	}

	if category != "" && category != "all" {
		filter += " AND category = {:category}"
		params["category"] = category
	}

	if folder != "" && folder != "all" {
		filter += " AND folder = {:folder}"
		params["folder"] = folder
	}

	if tags != "" {
		filter += " AND tags LIKE {:tags}"
		params["tags"] = "%" + tags + "%"
	}

	if search != "" {
		filter += " AND (title LIKE {:search} OR content LIKE {:search})"
		params["search"] = "%" + search + "%"
	}


	// Set sorting
	sort := "-updated" // Default: recently updated first
	switch sortBy {
	case "created":
		sort = "-created"
	case "title":
		sort = "title"
	case "category":
		sort = "category"
	case "folder":
		sort = "folder"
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
		messages[i] = SavedMessageResponse{
			ID:          record.Id,
			UserID:      record.GetString("user_id"),
			Title:       record.GetString("title"),
			Content:     record.GetString("content"),
			ContentType: record.GetString("content_type"),
			Category:    record.GetString("category"),
			Tags:        record.GetString("tags"),
			Folder:      record.GetString("folder"),
			SourceInfo: func() map[string]interface{} {
		if sourceInfo := record.Get("source_info"); sourceInfo != nil {
			if sourceMap, ok := sourceInfo.(map[string]interface{}); ok {
				return sourceMap
			}
		}
		return nil
	}(),
			Created:     record.GetString("created"),
			Updated:     record.GetString("updated"),
		}
	}

	// Get total count for this user
	totalRecords, err := e.App.CountRecords("saved_messages", dbx.NewExp("user_id = {:user_id}", dbx.Params{
		"user_id": userID,
	}))
	if err != nil {
		totalRecords = 0
	}

	// Get unique categories for this user
	categories := []string{}
	categoryRecords, err := e.App.FindRecordsByFilter("saved_messages", "user_id = {:user_id} && category != '' && category IS NOT NULL", "category", 100, 0, map[string]interface{}{
		"user_id": userID,
	})
	if err == nil {
		seen := make(map[string]bool)
		for _, record := range categoryRecords {
			cat := record.GetString("category")
			if cat != "" && !seen[cat] {
				categories = append(categories, cat)
				seen[cat] = true
			}
		}
	}

	response := map[string]interface{}{
		"success": true,
		"data": map[string]interface{}{
			"messages":   messages,
			"total":      totalRecords,
			"limit":      limitInt,
			"offset":     offsetInt,
			"categories": categories,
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

	// Get user ID from authentication - always use pubkey for consistency
	userID := ""
	if pubkey := e.Request.Header.Get("X-Pubkey"); pubkey != "" {
		userID = pubkey
	} else {
		return e.BadRequestError("Pubkey header is required for saved messages", nil)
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

	// Verify ownership - users can only delete their own saved messages
	if record.GetString("user_id") != userID {
		return e.ForbiddenError("You can only delete your own saved messages", nil)
	}

	// Delete the record
	if err := e.App.Delete(record); err != nil {
		return e.InternalServerError("Failed to delete saved message", err)
	}

	// Send NATS update via temporary channel
	if natsManager := getNATSManager(e.App); natsManager != nil && natsManager.IsConnected() {
		tempChannelManager := natsManager.GetTempChannelManager()
		if tempChannelManager != nil {
			// Try to get user's active session for temporary channel
			if kvManager := natsManager.GetKVManager(); kvManager != nil {
				if activeSession, err := kvManager.GetSessionsByUser(userID); err == nil && len(activeSession) > 0 {
					// Use the first active session
					session := activeSession[0]
					tempMessage := nats.TempChannelMessage{
						ID:        "deleted_" + savedMessageID,
						ChannelID: session.SessionID,
						Content:   "Saved message deleted",
						Type:      "saved_message_deleted",
						Pubkey:    userID,
						Nickname:  "System",
						Timestamp: time.Now(),
						Metadata: map[string]interface{}{
							"action":    "deleted",
							"messageId": savedMessageID,
						},
					}

					if err := tempChannelManager.SendMessage(session.SessionID, userID, tempMessage.Content, tempMessage.Type, tempMessage.Pubkey, tempMessage.Nickname, tempMessage.Metadata); err != nil {
						// Fallback to user's personal saved-messages channel if temp channel fails
						log.Printf("[SavedMessages] Warning: Failed to send delete via temp channel, falling back to global: %v", err)
						sendGlobalNATSUpdate(natsManager, userID, "deleted", map[string]interface{}{
							"messageId": savedMessageID,
						})
					}
				} else {
					// No active session, use global channel
					sendGlobalNATSUpdate(natsManager, userID, "deleted", map[string]interface{}{
						"id": savedMessageID,
					})
				}
			} else {
				// KV manager not available, use global channel
				sendGlobalNATSUpdate(natsManager, userID, "deleted", map[string]interface{}{
					"messageId": savedMessageID,
				})
			}
		}
	}

	response := map[string]interface{}{
		"success": true,
		"message": "Saved message deleted successfully",
	}

	return e.JSON(http.StatusOK, response)
}

// Helper functions for NATS integration

// getNATSManager retrieves the NATS manager from app context
func getNATSManager(app core.App) *nats.Manager {
	if manager := app.Store().Get("natsManager"); manager != nil {
		if natsManager, ok := manager.(*nats.Manager); ok {
			return natsManager
		}
	}
	return nil
}

// getSessionManager retrieves the session manager from app context
func getSessionManager(app core.App) *nats.Manager {
	if manager := app.Store().Get("natsManager"); manager != nil {
		if natsManager, ok := manager.(*nats.Manager); ok {
			return natsManager
		}
	}
	return nil
}

// sendGlobalNATSUpdate sends a message to the user's personal saved-messages.updates channel
func sendGlobalNATSUpdate(natsManager *nats.Manager, userID, actionType string, data interface{}) {
	if natsManager == nil || !natsManager.IsConnected() {
		return
	}

	var message map[string]interface{}

	switch actionType {
	case "saved":
		message = map[string]interface{}{
			"type":    "saved",
			"message": data,
		}
	case "deleted":
		// For deleted messages, data should contain messageId
		if dataMap, ok := data.(map[string]interface{}); ok {
			if messageId, exists := dataMap["messageId"]; exists {
				message = map[string]interface{}{
					"type":      "deleted",
					"messageId": messageId,
				}
			} else if id, exists := dataMap["id"]; exists {
				// Fallback for old format using "id"
				message = map[string]interface{}{
					"type":      "deleted",
					"messageId": id,
				}
			} else {
				log.Printf("[SavedMessages] Delete message missing messageId field")
				return
			}
		} else {
			log.Printf("[SavedMessages] Delete message data is not a map")
			return
		}
	default:
		log.Printf("[SavedMessages] Unknown action type: %s", actionType)
		return
	}

	if messageData, err := json.Marshal(message); err == nil {
		// Use the existing connection to publish to user's personal channel
		if conn := natsManager.GetConn(); conn != nil {
			// Publish to user-specific channel: personal.{userID}.saved-messages.updates
			userChannel := fmt.Sprintf("personal.%s.saved-messages.updates", userID)
			if err := conn.Publish(userChannel, messageData); err != nil {
				log.Printf("[SavedMessages] Failed to publish to user channel %s: %v", userChannel, err)
			} else {
				log.Printf("[SavedMessages] Successfully published to user channel: %s", userChannel)
			}
		}
	}
}