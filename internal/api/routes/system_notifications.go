package routes

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// SystemNotification represents a system notification
type SystemNotification struct {
	ID        string `json:"id"`
	Content   string `json:"content"`
	Type      string `json:"type"`
	Priority  string `json:"priority"`
	Read      bool   `json:"read"`
	CreatedAt string `json:"created_at"`
	ReadAt    string `json:"read_at,omitempty"`
	ActionURL string `json:"action_url,omitempty"`
}

// SystemNotificationRequest represents a notification creation request (internal API)
type SystemNotificationRequest struct {
	UserID    string `json:"user_id" binding:"required"`
	Content   string `json:"content" binding:"required"`
	Type      string `json:"type"`
	Priority  string `json:"priority"`
	SessionID string `json:"session_id,omitempty"`
	ActionURL string `json:"action_url,omitempty"`
}

// SystemNotificationListResponse represents paginated notification list
type SystemNotificationListResponse struct {
	Notifications []SystemNotification `json:"notifications"`
	Total         int                   `json:"total"`
	UnreadCount   int                   `json:"unread_count"`
}

// RegisterSystemNotificationRoutes registers system notification management routes
func RegisterSystemNotificationRoutes(se *core.ServeEvent) {
	// Get user notifications
	se.Router.GET("/api/notifications", GetUserSystemNotifications)

	// Mark notification as read
	se.Router.POST("/api/notifications/{id}/read", MarkSystemNotificationRead)

	// Mark all notifications as read
	se.Router.POST("/api/notifications/read-all", MarkAllSystemNotificationsRead)

	// Delete notification
	se.Router.DELETE("/api/notifications/{id}", DeleteSystemNotification)

	// Internal API: Send notification (admin only)
	se.Router.POST("/api/internal/notifications", SendSystemNotification)
}

// GetUserSystemNotifications retrieves notifications for the authenticated user
// @Summary Get user notifications
// @Description Retrieves notifications for the authenticated user with optional filtering
// @Tags notifications
// @Produce json
// @Param limit query int false "Limit number of notifications" example(20)
// @Param unread_only query bool false "Only return unread notifications" example(false)
// @Success 200 {object} SystemNotificationListResponse "Notifications retrieved successfully"
// @Failure 401 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/notifications [get]
func GetUserSystemNotifications(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Parse query parameters
	limit := e.Request.URL.Query().Get("limit")
	unreadOnly := e.Request.URL.Query().Get("unread_only") == "true"

	// Set default limit
	if limit == "" {
		limit = "50"
	}

	// Build filter conditions
	filter := "user_id = {:user_id}"
	params := map[string]interface{}{
		"user_id": user.Id,
	}

	if unreadOnly {
		filter += " AND read = false"
	}

	// Query notifications
	records, err := e.App.FindRecordsByFilter(
		"system_notifications",
		filter,
		"-created",
		parseSystemLimitToInt(limit),
		0,
		params,
	)
	if err != nil {
		return apis.NewInternalServerError("Failed to fetch notifications", err)
	}

	// Count unread notifications
	unreadRecords, err := e.App.FindRecordsByFilter(
		"system_notifications",
		"user_id = {:user_id} AND read = false",
		"",
		0, 0,
		map[string]interface{}{"user_id": user.Id},
	)
	if err != nil {
		log.Printf("[SystemNotifications] Warning: Failed to count unread notifications: %v", err)
		unreadRecords = []*core.Record{}
	}

	// Convert to response format
	notifications := make([]SystemNotification, len(records))
	for i, record := range records {
		notifications[i] = SystemNotification{
			ID:        record.GetString("id"),
			Content:   record.GetString("content"),
			Type:      record.GetString("type"),
			Priority:  record.GetString("priority"),
			Read:      record.GetBool("read"),
			CreatedAt: record.GetDateTime("created").Time().Format(http.TimeFormat),
			ActionURL: record.GetString("action_url"),
		}

		if readAt := record.GetDateTime("read_at"); !readAt.IsZero() {
			notifications[i].ReadAt = readAt.Time().Format(http.TimeFormat)
		}
	}

	response := SystemNotificationListResponse{
		Notifications: notifications,
		Total:         len(notifications),
		UnreadCount:   len(unreadRecords),
	}

	return e.JSON(http.StatusOK, response)
}

// MarkSystemNotificationRead marks a specific notification as read
// @Summary Mark notification as read
// @Description Marks a specific notification as read for the authenticated user
// @Tags notifications
// @Produce json
// @Param id path string true "Notification ID"
// @Success 200 {object} map[string]string "Notification marked as read successfully"
// @Failure 401 {object} apis.ErrorResponse
// @Failure 404 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/notifications/{id}/read [post]
func MarkSystemNotificationRead(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	notificationID := e.Request.PathValue("id")
	if notificationID == "" {
		return apis.NewBadRequestError("Notification ID is required", nil)
	}

	// Find the notification
	records, err := e.App.FindRecordsByFilter(
		"system_notifications",
		"id = {:id} AND user_id = {:user_id}",
		"",
		1, 0,
		map[string]interface{}{
			"id":      notificationID,
			"user_id": user.Id,
		},
	)
	if err != nil || len(records) == 0 {
		return apis.NewNotFoundError("Notification not found", err)
	}

	record := records[0]

	// Check if already read
	if record.GetBool("read") {
		return e.JSON(http.StatusOK, map[string]string{
			"message": "Notification already marked as read",
		})
	}

	// Mark as read
	record.Set("read", true)
	record.Set("read_at", time.Now())

	if err := e.App.Save(record); err != nil {
		return apis.NewInternalServerError("Failed to mark notification as read", err)
	}

	return e.JSON(http.StatusOK, map[string]string{
		"message": "Notification marked as read successfully",
		"id":      notificationID,
	})
}

// MarkAllSystemNotificationsRead marks all notifications as read for the authenticated user
// @Summary Mark all notifications as read
// @Description Marks all unread notifications as read for the authenticated user
// @Tags notifications
// @Produce json
// @Success 200 {object} map[string]interface{} "All notifications marked as read successfully"
// @Failure 401 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/notifications/read-all [post]
func MarkAllSystemNotificationsRead(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Find all unread notifications
	records, err := e.App.FindRecordsByFilter(
		"system_notifications",
		"user_id = {:user_id} AND read = false",
		"",
		0, 0,
		map[string]interface{}{"user_id": user.Id},
	)
	if err != nil {
		return apis.NewInternalServerError("Failed to fetch unread notifications", err)
	}

	updatedCount := 0
	for _, record := range records {
		record.Set("read", true)
		record.Set("read_at", time.Now())

		if err := e.App.Save(record); err != nil {
			log.Printf("[SystemNotifications] Failed to mark notification %s as read: %v", record.Id, err)
		} else {
			updatedCount++
		}
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message":      "All notifications marked as read successfully",
		"updated_count": updatedCount,
	})
}

// DeleteSystemNotification deletes a notification for the authenticated user
// @Summary Delete notification
// @Description Deletes a specific notification for the authenticated user
// @Tags notifications
// @Produce json
// @Param id path string true "Notification ID"
// @Success 200 {object} map[string]string "Notification deleted successfully"
// @Failure 401 {object} apis.ErrorResponse
// @Failure 404 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/notifications/{id} [delete]
func DeleteSystemNotification(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	notificationID := e.Request.PathValue("id")
	if notificationID == "" {
		return apis.NewBadRequestError("Notification ID is required", nil)
	}

	// Find the notification
	records, err := e.App.FindRecordsByFilter(
		"system_notifications",
		"id = {:id} AND user_id = {:user_id}",
		"",
		1, 0,
		map[string]interface{}{
			"id":      notificationID,
			"user_id": user.Id,
		},
	)
	if err != nil || len(records) == 0 {
		return apis.NewNotFoundError("Notification not found", err)
	}

	record := records[0]

	// Delete the notification
	if err := e.App.Delete(record); err != nil {
		return apis.NewInternalServerError("Failed to delete notification", err)
	}

	return e.JSON(http.StatusOK, map[string]string{
		"message": "Notification deleted successfully",
		"id":      notificationID,
	})
}

// SendSystemNotification sends a system notification (internal API, admin only)
// @Summary Send notification (internal)
// @Description Sends a system notification to a user (internal API, admin only)
// @Tags notifications
// @Accept json
// @Produce json
// @Param notification body SystemNotificationRequest true "Notification data"
// @Success 201 {object} SystemNotification "Notification sent successfully"
// @Failure 400 {object} apis.ErrorResponse
// @Failure 401 {object} apis.ErrorResponse
// @Failure 403 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/internal/notifications [post]
func SendSystemNotification(e *core.RequestEvent) error {
	// Verify authentication and admin privileges
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Check if user is admin
	isAdmin := false
	if userRecord, err := e.App.FindRecordById("chat_users", user.Id); err == nil {
		isAdmin = userRecord.GetBool("is_admin")
	}

	if !isAdmin {
		return apis.NewForbiddenError("Admin access required", nil)
	}

	// Parse request body
	var req SystemNotificationRequest
	if err := e.BindBody(&req); err != nil {
		return apis.NewBadRequestError("Invalid request body", err)
	}

	// Validate required fields
	if req.UserID == "" {
		return apis.NewBadRequestError("user_id is required", nil)
	}
	if req.Content == "" {
		return apis.NewBadRequestError("content is required", nil)
	}

	// Set default values
	if req.Type == "" {
		req.Type = "info"
	}
	if req.Priority == "" {
		req.Priority = "medium"
	}

	// Validate type and priority
	validTypes := map[string]bool{"info": true, "warning": true, "error": true, "success": true}
	validPriorities := map[string]bool{"low": true, "medium": true, "high": true}

	if !validTypes[req.Type] {
		return apis.NewBadRequestError("Invalid notification type", nil)
	}
	if !validPriorities[req.Priority] {
		return apis.NewBadRequestError("Invalid notification priority", nil)
	}

	// Get collection
	collection, err := e.App.FindCollectionByNameOrId("system_notifications")
	if err != nil {
		return apis.NewInternalServerError("Failed to find notifications collection", err)
	}

	// Create notification record
	record := core.NewRecord(collection)
	record.Set("id", uuid.New().String())
	record.Set("user_id", req.UserID)
	record.Set("content", req.Content)
	record.Set("type", req.Type)
	record.Set("priority", req.Priority)
	record.Set("read", false)

	if req.SessionID != "" {
		record.Set("session_id", req.SessionID)
	}
	if req.ActionURL != "" {
		record.Set("action_url", req.ActionURL)
	}

	// Save notification
	if err := e.App.Save(record); err != nil {
		return apis.NewInternalServerError("Failed to create notification", err)
	}

	// Send NATS notification via temporary channel
	if natsManager := getNATSManagerForNotifications(e.App); natsManager != nil && natsManager.IsConnected() {
		tempChannelManager := natsManager.GetTempChannelManager()
		if tempChannelManager != nil {
			// Try to get user's active session for temporary channel
			if kvManager := natsManager.GetKVManager(); kvManager != nil {
				if activeSession, err := kvManager.GetSessionsByUser(req.UserID); err == nil && len(activeSession) > 0 {
					// Use the first active session
					session := activeSession[0]
					tempMessage := nats.TempChannelMessage{
						ID:        "notification_" + record.GetString("id"),
						ChannelID: session.SessionID,
						Content:   req.Content,
						Type:      "system_notification",
						Pubkey:    req.UserID,
						Nickname:  "System",
						Timestamp: time.Now(),
						Metadata: map[string]interface{}{
							"notificationId": record.GetString("id"),
							"type":           req.Type,
							"priority":       req.Priority,
							"actionUrl":      req.ActionURL,
							"sessionId":      req.SessionID,
						},
					}

					if err := tempChannelManager.SendMessage(session.SessionID, req.UserID, tempMessage.Content, tempMessage.Type, tempMessage.Pubkey, tempMessage.Nickname, tempMessage.Metadata); err != nil {
						// Fallback to global notifications channel if temp channel fails
						log.Printf("[SystemNotifications] Warning: Failed to send via temp channel, falling back to global: %v", err)
						sendGlobalNotification(natsManager, req.UserID, req.Type, req.Content, map[string]interface{}{
							"notificationId": record.GetString("id"),
							"priority":       req.Priority,
							"actionUrl":      req.ActionURL,
							"sessionId":      req.SessionID,
						})
					}
				} else {
					// No active session, use global channel
					sendGlobalNotification(natsManager, req.UserID, req.Type, req.Content, map[string]interface{}{
						"notificationId": record.GetString("id"),
						"priority":       req.Priority,
						"actionUrl":      req.ActionURL,
						"sessionId":      req.SessionID,
					})
				}
			} else {
				// KV manager not available, use global channel
				sendGlobalNotification(natsManager, req.UserID, req.Type, req.Content, map[string]interface{}{
					"notificationId": record.GetString("id"),
					"priority":       req.Priority,
					"actionUrl":      req.ActionURL,
					"sessionId":      req.SessionID,
				})
			}
		}
	}

	// Return created notification
	response := SystemNotification{
		ID:        record.GetString("id"),
		Content:   record.GetString("content"),
		Type:      record.GetString("type"),
		Priority:  record.GetString("priority"),
		Read:      record.GetBool("read"),
		CreatedAt: record.GetDateTime("created").Time().Format(http.TimeFormat),
		ActionURL: record.GetString("action_url"),
	}

	return e.JSON(http.StatusCreated, response)
}

// Helper functions

func parseSystemLimitToInt(limitStr string) int {
	limit := 50 // default
	if limitStr != "" {
		if l, err := strconv.Atoi(limitStr); err == nil && l > 0 {
			limit = l
		}
	}
	return limit
}

// Helper functions for NATS integration

// getNATSManagerForNotifications retrieves the NATS manager from app context
func getNATSManagerForNotifications(app core.App) *nats.Manager {
	if manager := app.Store().Get("natsManager"); manager != nil {
		if natsManager, ok := manager.(*nats.Manager); ok {
			return natsManager
		}
	}
	return nil
}

// getSessionManagerForNotifications retrieves the session manager from app context
func getSessionManagerForNotifications(app core.App) *nats.Manager {
	if manager := app.Store().Get("natsManager"); manager != nil {
		if natsManager, ok := manager.(*nats.Manager); ok {
			return natsManager
		}
	}
	return nil
}

// sendGlobalNotification sends a notification to the global notifications channel
func sendGlobalNotification(natsManager *nats.Manager, userID, notificationType, content string, metadata map[string]interface{}) {
	if natsManager == nil || !natsManager.IsConnected() {
		return
	}

	message := map[string]interface{}{
		"type":    notificationType,
		"userId":  userID,
		"content": content,
		"data":    metadata,
	}

	if messageData, err := json.Marshal(message); err == nil {
		// Use the existing connection to publish to global channel
		if conn := natsManager.GetConn(); conn != nil {
			// Use new naming convention for system notifications
			if err := conn.Publish("system.broadcast", messageData); err != nil {
				log.Printf("[SystemNotifications] Failed to publish to global channel: %v", err)
			}
		}
	}
}