package routes

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/morxi/NiteChat/internal/websocket"
	"github.com/pocketbase/pocketbase/core"
)

// UserTopicManager interface for dependency injection
type UserTopicManager interface {
	AllocateTopicPrefix(userID, webSocketConnID string) (*websocket.UserTopicMapping, error)
	GetUserMapping(userID string) (*websocket.UserTopicMapping, error)
	UpdateLastSeen(userID string) error
	DeallocateTopicPrefix(userID string) error
	GetUserTopicPrefix(userID string) (string, error)
	TranslateUserSubject(userID, originalSubject string) (string, error)
	GetActiveUserCount() int
	GetAllMappings() map[string]*websocket.UserTopicMapping
}

// RegisterUserTopicRoutes registers user topic management routes
func RegisterUserTopicRoutes(se *core.ServeEvent, topicManager UserTopicManager) {
	router := se.Router

	// Allocate topic prefix for user
	router.POST("/api/users/{userId}/topics", func(re *core.RequestEvent) error {
		userID := re.Request.PathValue("userId")
		return handleAllocateTopicPrefix(re, topicManager, userID)
	})

	// Get user's topic mapping
	router.GET("/api/users/{userId}/topics", func(re *core.RequestEvent) error {
		userID := re.Request.PathValue("userId")
		return handleGetUserTopicMapping(re, topicManager, userID)
	})

	// Update user's last seen (heartbeat)
	router.POST("/api/users/{userId}/topics/heartbeat", func(re *core.RequestEvent) error {
		userID := re.Request.PathValue("userId")
		return handleUserTopicHeartbeat(re, topicManager, userID)
	})

	// Deallocate topic prefix for user
	router.DELETE("/api/users/{userId}/topics", func(re *core.RequestEvent) error {
		userID := re.Request.PathValue("userId")
		return handleDeallocateTopicPrefix(re, topicManager, userID)
	})

	// Translate user subject
	router.POST("/api/users/{userId}/topics/translate", func(re *core.RequestEvent) error {
		userID := re.Request.PathValue("userId")
		return handleTranslateUserSubject(re, topicManager, userID)
	})

	// Get stats about user topics
	router.GET("/api/topics/stats", func(re *core.RequestEvent) error {
		return handleGetTopicStats(re, topicManager)
	})

	// Admin: Get all user mappings
	router.GET("/api/admin/topics/mappings", func(re *core.RequestEvent) error {
		return handleGetAllMappings(re, topicManager)
	})
}


// handleAllocateTopicPrefix allocates a new topic prefix for a user
func handleAllocateTopicPrefix(re *core.RequestEvent, topicManager UserTopicManager, userID string) error {
	if userID == "" {
		return re.JSON(http.StatusBadRequest, map[string]string{
			"error": "User ID is required",
		})
	}

	// Get WebSocket connection ID from request body if provided
	var requestBody struct {
		WebSocketConnID string `json:"websocket_conn_id"`
	}

	if err := json.NewDecoder(re.Request.Body).Decode(&requestBody); err != nil {
		// If no body or invalid JSON, use empty string
		requestBody.WebSocketConnID = ""
	}

	// Allocate topic prefix
	mapping, err := topicManager.AllocateTopicPrefix(userID, requestBody.WebSocketConnID)
	if err != nil {
		return re.JSON(http.StatusInternalServerError, map[string]string{
			"error": err.Error(),
		})
	}

	return re.JSON(http.StatusOK, map[string]interface{}{
		"message":     "Topic prefix allocated successfully",
		"mapping":     mapping,
		"allocatedAt": time.Now().Format(time.RFC3339),
	})
}

// handleGetUserTopicMapping retrieves a user's topic mapping
func handleGetUserTopicMapping(re *core.RequestEvent, topicManager UserTopicManager, userID string) error {
	if userID == "" {
		return re.JSON(http.StatusBadRequest, map[string]string{
			"error": "User ID is required",
		})
	}

	mapping, err := topicManager.GetUserMapping(userID)
	if err != nil {
		return re.JSON(http.StatusNotFound, map[string]string{
			"error": err.Error(),
		})
	}

	return re.JSON(http.StatusOK, map[string]interface{}{
		"message": "Topic mapping found",
		"mapping": mapping,
	})
}

// handleUserTopicHeartbeat updates the user's last seen time
func handleUserTopicHeartbeat(re *core.RequestEvent, topicManager UserTopicManager, userID string) error {
	if userID == "" {
		return re.JSON(http.StatusBadRequest, map[string]string{
			"error": "User ID is required",
		})
	}

	err := topicManager.UpdateLastSeen(userID)
	if err != nil {
		return re.JSON(http.StatusNotFound, map[string]string{
			"error": err.Error(),
		})
	}

	return re.JSON(http.StatusOK, map[string]string{
		"message": "Heartbeat updated successfully",
		"timestamp": time.Now().Format(time.RFC3339),
	})
}

// handleDeallocateTopicPrefix deallocates a user's topic prefix
func handleDeallocateTopicPrefix(re *core.RequestEvent, topicManager UserTopicManager, userID string) error {
	if userID == "" {
		return re.JSON(http.StatusBadRequest, map[string]string{
			"error": "User ID is required",
		})
	}

	err := topicManager.DeallocateTopicPrefix(userID)
	if err != nil {
		return re.JSON(http.StatusNotFound, map[string]string{
			"error": err.Error(),
		})
	}

	return re.JSON(http.StatusOK, map[string]string{
		"message": "Topic prefix deallocated successfully",
		"timestamp": time.Now().Format(time.RFC3339),
	})
}

// handleTranslateUserSubject translates a user's subject with their topic prefix
func handleTranslateUserSubject(re *core.RequestEvent, topicManager UserTopicManager, userID string) error {
	if userID == "" {
		return re.JSON(http.StatusBadRequest, map[string]string{
			"error": "User ID is required",
		})
	}

	var requestBody struct {
		Subject string `json:"subject"`
	}

	if err := json.NewDecoder(re.Request.Body).Decode(&requestBody); err != nil {
		return re.JSON(http.StatusBadRequest, map[string]string{
			"error": "Invalid request body: " + err.Error(),
		})
	}

	if requestBody.Subject == "" {
		return re.JSON(http.StatusBadRequest, map[string]string{
			"error": "Subject is required",
		})
	}

	translatedSubject, err := topicManager.TranslateUserSubject(userID, requestBody.Subject)
	if err != nil {
		return re.JSON(http.StatusNotFound, map[string]string{
			"error": err.Error(),
		})
	}

	return re.JSON(http.StatusOK, map[string]interface{}{
		"message":           "Subject translated successfully",
		"original_subject":  requestBody.Subject,
		"translated_subject": translatedSubject,
	})
}

// handleGetTopicStats returns statistics about user topics
func handleGetTopicStats(re *core.RequestEvent, topicManager UserTopicManager) error {
	activeCount := topicManager.GetActiveUserCount()
	allMappings := topicManager.GetAllMappings()

	// Calculate additional stats
	expiredSoon := 0
	oneHourFromNow := time.Now().Add(time.Hour)

	for _, mapping := range allMappings {
		if mapping.ExpiresAt.Before(oneHourFromNow) {
			expiredSoon++
		}
	}

	return re.JSON(http.StatusOK, map[string]interface{}{
		"message":           "Topic statistics retrieved successfully",
		"active_users":      activeCount,
		"total_mappings":    len(allMappings),
		"expiring_soon":     expiredSoon,
		"timestamp":        time.Now().Format(time.RFC3339),
	})
}

// handleGetAllMappings returns all user mappings (admin only)
func handleGetAllMappings(re *core.RequestEvent, topicManager UserTopicManager) error {
	// TODO: Add authentication check for admin access
	allMappings := topicManager.GetAllMappings()

	// Convert to slice for JSON response
	mappings := make([]*websocket.UserTopicMapping, 0, len(allMappings))
	for _, mapping := range allMappings {
		mappings = append(mappings, mapping)
	}

	return re.JSON(http.StatusOK, map[string]interface{}{
		"message":  "All user mappings retrieved successfully",
		"mappings": mappings,
		"count":    len(mappings),
		"timestamp": time.Now().Format(time.RFC3339),
	})
}