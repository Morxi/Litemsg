package routes

import (
	"net/http"

	"github.com/pocketbase/pocketbase/core"
)

// Unified channel/conversation info response
type UnifiedChannelInfo struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Type        string      `json:"type"`        // "channel" or "conversation"
	SubType     string      `json:"sub_type"`    // "public", "private", "private_message", "group", etc.
	Description string      `json:"description"`
	Avatar      string      `json:"avatar"`
	ChannelData interface{} `json:"channel_data,omitempty"` // Full channel data
}

// Register channel info routes
func RegisterChannelInfoRoutes(se *core.ServeEvent) {
	// Get unified channel info by ID - tries both channels and conversations
	se.Router.GET("/api/channel-info/{id}", func(e *core.RequestEvent) error {
		channelId := e.Request.PathValue("id")
		if channelId == "" {
			return e.JSON(http.StatusBadRequest, map[string]string{
				"error": "Channel ID is required",
			})
		}

		// Try to get as conversation first
		record, err := e.App.FindFirstRecordByData(
			"conversations",
			"id",
			channelId,
		)

		if err == nil && record != nil {
			// Found in conversations table
			channelType := record.GetString("type")
			if channelType == "" {
				channelType = "private_message" // Default for conversations
			}

			response := UnifiedChannelInfo{
				ID:          record.Id,
				Name:        record.GetString("name"),
				Type:        "conversation",
				SubType:     channelType,
				Description: record.GetString("description"),
				Avatar:      record.GetString("avatar"),
			}

			// Include full conversation data as JSON
			channelData := map[string]interface{}{
				"id":          record.Id,
				"name":        record.GetString("name"),
				"type":        record.GetString("type"),
				"description": record.GetString("description"),
				"avatar":      record.GetString("avatar"),
				"created":     record.GetDateTime("created").Time(),
				"updated":     record.GetDateTime("updated").Time(),
			}
			response.ChannelData = channelData

			return e.JSON(http.StatusOK, response)
		}

		// Try to get as channel
		channelRecord, err := e.App.FindFirstRecordByData(
			"channels",
			"id",
			channelId,
		)

		if err == nil && channelRecord != nil {
			// Found in channels table
			channelType := channelRecord.GetString("type")
			if channelType == "" {
				channelType = "public" // Default for channels
			}

			response := UnifiedChannelInfo{
				ID:          channelRecord.Id,
				Name:        channelRecord.GetString("name"),
				Type:        "channel",
				SubType:     channelType,
				Description: channelRecord.GetString("description"),
			}

			// Include full channel data as JSON
			channelData := map[string]interface{}{
				"id":                   channelRecord.Id,
				"name":                 channelRecord.GetString("name"),
				"type":                 channelRecord.GetString("type"),
				"description":          channelRecord.GetString("description"),
				"created":              channelRecord.GetDateTime("created").Time(),
				"updated":              channelRecord.GetDateTime("updated").Time(),
				"persist_messages":     channelRecord.GetBool("persist_messages"),
				"allow_guest_messages": channelRecord.GetBool("allow_guest_messages"),
				"allow_guest_uploads":  channelRecord.GetBool("allow_guest_uploads"),
				"is_private":           channelRecord.GetBool("is_private"),
			}
			response.ChannelData = channelData

			return e.JSON(http.StatusOK, response)
		}

		// Not found in either table
		return e.JSON(http.StatusNotFound, map[string]string{
			"error": "Channel or conversation not found",
		})
	})

	// Get channel type by ID only (lightweight version)
	se.Router.GET("/api/channel-type/{id}", func(e *core.RequestEvent) error {
		channelId := e.Request.PathValue("id")
		if channelId == "" {
			return e.JSON(http.StatusBadRequest, map[string]string{
				"error": "Channel ID is required",
			})
		}

		// Check if it's a conversation by trying to find it
		record, err := e.App.FindFirstRecordByData(
			"conversations",
			"id",
			channelId,
		)
		if err == nil && record != nil {
			// Found in conversations table
			channelType := record.GetString("type")
			if channelType == "" {
				channelType = "private_message"
			}

			return e.JSON(http.StatusOK, map[string]string{
				"type":     "conversation",
				"sub_type": channelType,
			})
		}

		// Check if it's a channel by trying to find it
		channelRecord, err := e.App.FindFirstRecordByData(
			"channels",
			"id",
			channelId,
		)
		if err == nil && channelRecord != nil {
			// Found in channels table
			channelType := channelRecord.GetString("type")
			if channelType == "" {
				channelType = "public"
			}

			return e.JSON(http.StatusOK, map[string]string{
				"type":     "channel",
				"sub_type": channelType,
			})
		}

		return e.JSON(http.StatusNotFound, map[string]string{
			"error": "Channel or conversation not found",
		})
	})
}