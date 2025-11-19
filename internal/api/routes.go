package api

import (
	"crypto/rand"
	"encoding/hex"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/morxi/LiteMsg/internal/auth"
	"github.com/morxi/LiteMsg/internal/nats"
	natsgo "github.com/nats-io/nats.go"
	"github.com/pocketbase/pocketbase/core"
)

func RegisterRoutes(se *core.ServeEvent, natsManager *nats.Manager, orchestrator *nats.Orchestrator) {
	// Auth API Routes
	se.Router.POST("/api/auth/register", auth.Register)

	se.Router.GET("/api/auth/me", func(e *core.RequestEvent) error {
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		return auth.GetUserInfo(e)
	})

	se.Router.PATCH("/api/auth/nickname", func(e *core.RequestEvent) error {
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		return auth.UpdateNickname(e)
	})

	// Public user info endpoint - get user by pubkey (no auth required)
	se.Router.GET("/api/users/{pubkey}", func(e *core.RequestEvent) error {
		pubkey := e.Request.PathValue("pubkey")
		if pubkey == "" {
			return e.BadRequestError("Pubkey is required", nil)
		}

		// Find user by pubkey
		users, err := e.App.FindRecordsByFilter(
			"chat_users",
			"pubkey = {:pubkey}",
			"",
			1,
			0,
			map[string]interface{}{"pubkey": pubkey},
		)
		if err != nil || len(users) == 0 {
			return e.NotFoundError("User not found", err)
		}

		user := users[0]

		return e.JSON(http.StatusOK, map[string]interface{}{
			"id":       user.Id,
			"nickname": user.GetString("nickname"),
			"pubkey":   user.GetString("pubkey"),
			"is_admin": user.GetBool("is_admin"),
			"avatar":   user.GetString("avatar"),
			"created":  user.GetDateTime("created").Time(),
		})
	})

	// Chat API Routes - Get channels from database
	se.Router.GET("/api/channels", func(e *core.RequestEvent) error {
		records, err := e.App.FindRecordsByFilter("channels", "active = true", "-created", 0, 0)
		if err != nil {
			return e.InternalServerError("Failed to fetch channels", err)
		}

		// Convert to simpler format
		channels := make([]map[string]interface{}, 0, len(records))
		for _, record := range records {
			channels = append(channels, map[string]interface{}{
				"id":               record.Id,
				"name":             record.GetString("name"),
				"description":      record.GetString("description"),
				"persist_messages": record.GetBool("persist_messages"),
				"message_count":    int(record.GetFloat("message_count")),
				"created":          record.GetDateTime("created").Time(),
			})
		}

		return e.JSON(http.StatusOK, channels)
	})

	// Create new channel in database (admin only)
	se.Router.POST("/api/channels", func(e *core.RequestEvent) error {
		// Verify authentication and admin status
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		if err := auth.RequireAdmin()(e); err != nil {
			return err
		}

		data := struct {
			Name            string `json:"name"`
			Description     string `json:"description"`
			PersistMessages *bool  `json:"persist_messages"` // pointer to allow null
			MaxAgeDays      *int   `json:"max_age_days"`     // Max age in days for non-persistent channels
			MaxMsgs         *int   `json:"max_msgs"`         // Max messages for non-persistent channels
		}{}
		if err := e.BindBody(&data); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if data.Name == "" {
			return e.BadRequestError("Channel name is required", nil)
		}

		// Check if channel already exists
		existing, err := e.App.FindRecordsByFilter(
			"channels",
			"name = {:name}",
			"",
			1,
			0,
			map[string]interface{}{"name": data.Name},
		)
		if err != nil {
			return e.InternalServerError("Failed to check existing channel", err)
		}
		if len(existing) > 0 {
			return e.BadRequestError("Channel already exists", nil)
		}

		// Create channel record
		collection, err := e.App.FindCollectionByNameOrId("channels")
		if err != nil {
			return e.InternalServerError("Failed to find channels collection", err)
		}

		record := core.NewRecord(collection)
		record.Set("name", data.Name)
		record.Set("description", data.Description)

		// Default to true if not specified
		persistMessages := true
		if data.PersistMessages != nil {
			persistMessages = *data.PersistMessages
		}
		record.Set("persist_messages", persistMessages)
		record.Set("active", true)
		record.Set("message_count", 0)

		// Set retention settings for non-persistent channels
		if data.MaxAgeDays != nil {
			record.Set("max_age_days", *data.MaxAgeDays)
		} else {
			record.Set("max_age_days", 7) // Default 7 days
		}
		if data.MaxMsgs != nil {
			record.Set("max_msgs", *data.MaxMsgs)
		} else {
			record.Set("max_msgs", 1000) // Default 1000 messages
		}

		if err := e.App.Save(record); err != nil {
			return e.InternalServerError("Failed to create channel", err)
		}

		// Reload channels in NATS manager
		natsManager.ReloadChannels()

		if orchestrator != nil {
			if err := orchestrator.EnsureChannelConsumer(record.Id); err != nil {
				log.Printf("[API] Failed to ensure consumer for channel %s: %v", record.Id, err)
			}
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"id":               record.Id,
			"name":             record.GetString("name"),
			"description":      record.GetString("description"),
			"persist_messages": record.GetBool("persist_messages"),
			"message_count":    0,
			"created":          record.GetDateTime("created").Time(),
		})
	})

	// Update channel (admin only)
	se.Router.PATCH("/api/channels/{id}", func(e *core.RequestEvent) error {
		// Verify authentication and admin status
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		if err := auth.RequireAdmin()(e); err != nil {
			return err
		}

		id := e.Request.PathValue("id")
		if id == "" {
			return e.BadRequestError("Channel ID is required", nil)
		}

		record, err := e.App.FindRecordById("channels", id)
		if err != nil {
			return e.NotFoundError("Channel not found", err)
		}

		data := struct {
			Description     *string `json:"description"`
			PersistMessages *bool   `json:"persist_messages"`
			Active          *bool   `json:"active"`
		}{}
		if err := e.BindBody(&data); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		// Update fields if provided
		if data.Description != nil {
			record.Set("description", *data.Description)
		}
		if data.PersistMessages != nil {
			record.Set("persist_messages", *data.PersistMessages)
		}
		if data.Active != nil {
			record.Set("active", *data.Active)
		}

		if err := e.App.Save(record); err != nil {
			return e.InternalServerError("Failed to update channel", err)
		}

		// Reload channels in NATS manager
		natsManager.ReloadChannels()

		if orchestrator != nil && record.GetBool("active") {
			if err := orchestrator.EnsureChannelConsumer(record.Id); err != nil {
				log.Printf("[API] Failed to ensure consumer for channel %s: %v", record.Id, err)
			}
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"id":               record.Id,
			"name":             record.GetString("name"),
			"description":      record.GetString("description"),
			"persist_messages": record.GetBool("persist_messages"),
			"active":           record.GetBool("active"),
			"message_count":    int(record.GetFloat("message_count")),
		})
	})

	// Delete/Deactivate channel (admin only)
	se.Router.DELETE("/api/channels/{id}", func(e *core.RequestEvent) error {
		// Verify authentication and admin status
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		if err := auth.RequireAdmin()(e); err != nil {
			return err
		}

		id := e.Request.PathValue("id")
		if id == "" {
			return e.BadRequestError("Channel ID is required", nil)
		}

		record, err := e.App.FindRecordById("channels", id)
		if err != nil {
			return e.NotFoundError("Channel not found", err)
		}

		// Soft delete - just deactivate
		record.Set("active", false)
		if err := e.App.Save(record); err != nil {
			return e.InternalServerError("Failed to deactivate channel", err)
		}

		// Reload channels in NATS manager
		natsManager.ReloadChannels()

		return e.JSON(http.StatusOK, map[string]string{"status": "deactivated"})
	})

	// Permanently delete channel (including JetStream stream) (admin only)
	se.Router.DELETE("/api/channels/{id}/permanent", func(e *core.RequestEvent) error {
		// Verify authentication and admin status
		if err := auth.VerifySignature(e.App)(e); err != nil {
			return err
		}
		if err := auth.RequireAdmin()(e); err != nil {
			return err
		}

		id := e.Request.PathValue("id")
		if id == "" {
			return e.BadRequestError("Channel ID is required", nil)
		}

		record, err := e.App.FindRecordById("channels", id)
		if err != nil {
			return e.NotFoundError("Channel not found", err)
		}

		if orchestrator != nil {
			if err := orchestrator.RemoveChannel(id); err != nil {
				log.Printf("[API] Failed to remove channel '%s' from consumer: %v", id, err)
			}
		}

		if err := e.App.Delete(record); err != nil {
			return e.InternalServerError("Failed to delete channel", err)
		}

		natsManager.ReloadChannels()

		return e.JSON(http.StatusOK, map[string]string{"status": "deleted"})
	})

	// More specific route must come first
	se.Router.GET("/api/channels/{channel}/messages/persisted", func(e *core.RequestEvent) error {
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
	})

	se.Router.GET("/api/channels/{channel}/messages", func(e *core.RequestEvent) error {
		channel := e.Request.PathValue("channel")
		if channel == "" {
			return e.BadRequestError("Channel is required", nil)
		}

		var limit int
		if rawLimit := e.Request.URL.Query().Get("limit"); rawLimit != "" {
			if parsed, err := strconv.Atoi(rawLimit); err == nil {
				limit = parsed
			}
		}

		messages, err := natsManager.FetchHistory(channel, limit)
		if err != nil {
			return e.InternalServerError("Failed to load message history", err)
		}

		return e.JSON(http.StatusOK, messages)
	})

	se.Router.POST("/api/messages", func(e *core.RequestEvent) error {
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

		// Use authenticated user's nickname
		nickname := auth.GetAuthNickname(e)
		pubkey := auth.GetAuthPubkey(e)
		if nickname == "" || pubkey == "" {
			return e.UnauthorizedError("Invalid authentication", nil)
		}

		// Verify message pubkey matches auth pubkey
		if data.MessagePubkey != pubkey {
			return e.ForbiddenError("Message pubkey must match authenticated pubkey", nil)
		}

		msg := nats.Message{
			ID:        data.MessageID,
			Channel:   data.Channel,
			Nickname:  nickname,
			Content:   data.Content,
			Timestamp: time.Unix(data.Timestamp, 0),
			Pubkey:    data.MessagePubkey,
			Signature: data.MessageSig,
		}

		if err := natsManager.PublishMessage(msg); err != nil {
			return e.BadRequestError("Failed to send message", err)
		}

		return e.JSON(http.StatusOK, msg)
	})

	// NATS API Routes
	se.Router.POST("/api/nats/connect", func(e *core.RequestEvent) error {
		data := struct {
			Url string `json:"url"`
		}{}
		if err := e.BindBody(&data); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if data.Url == "" {
			data.Url = natsgo.DefaultURL
		}

		if err := natsManager.Connect(data.Url); err != nil {
			return e.BadRequestError("Failed to connect to NATS", err)
		}

		return e.JSON(http.StatusOK, map[string]string{"status": "Connected"})
	})

	se.Router.GET("/api/nats/status", func(e *core.RequestEvent) error {
		return e.JSON(http.StatusOK, map[string]string{"status": natsManager.Status()})
	})

	se.Router.POST("/api/nats/publish", func(e *core.RequestEvent) error {
		data := struct {
			Subject string `json:"subject"`
			Message string `json:"message"`
		}{}
		if err := e.BindBody(&data); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if err := natsManager.Publish(data.Subject, data.Message); err != nil {
			return e.BadRequestError("Failed to publish message", err)
		}

		return e.JSON(http.StatusOK, map[string]string{"status": "Published"})
	})

	// Consumer status endpoint
	se.Router.GET("/api/consumer/status", func(e *core.RequestEvent) error {
		if orchestrator == nil {
			return e.JSON(http.StatusOK, map[string]string{"error": "orchestrator not initialized"})
		}
		status := orchestrator.GetConsumerStatus()
		return e.JSON(http.StatusOK, status)
	})

	// Get persisted messages from PocketBase DB
	se.Router.GET("/api/messages/persisted", func(e *core.RequestEvent) error {
		channel := e.Request.URL.Query().Get("channel")
		limit := parseLimit(e.Request.URL.Query().Get("limit"), 50)

		messages, err := fetchPersistedMessages(e.App, channel, limit)
		if err != nil {
			return e.InternalServerError("Failed to fetch messages", err)
		}

		return e.JSON(http.StatusOK, messages)
	})

	// Archive statistics endpoint
	se.Router.GET("/api/messages/archive/stats", func(e *core.RequestEvent) error {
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
	})

	// Bot Management API Routes
	// Get all bots for a specific channel
	se.Router.GET("/api/channels/{id}/bots", func(e *core.RequestEvent) error {
		channelId := e.Request.PathValue("id")
		if channelId == "" {
			return e.BadRequestError("Channel ID is required", nil)
		}

		records, err := e.App.FindRecordsByFilter(
			"bots",
			"channel = {:channelId}",
			"-created",
			0,
			0,
			map[string]interface{}{"channelId": channelId},
		)
		if err != nil {
			return e.InternalServerError("Failed to fetch bots", err)
		}

		bots := make([]map[string]interface{}, 0, len(records))
		for _, record := range records {
			bots = append(bots, map[string]interface{}{
				"id":          record.Id,
				"name":        record.GetString("name"),
				"description": record.GetString("description"),
				"token":       record.GetString("token"),
				"enabled":     record.GetBool("enabled"),
				"created":     record.GetDateTime("created").Time(),
			})
		}

		return e.JSON(http.StatusOK, bots)
	})

	// Create a new bot for a channel
	se.Router.POST("/api/channels/{id}/bots", func(e *core.RequestEvent) error {
		channelId := e.Request.PathValue("id")
		if channelId == "" {
			return e.BadRequestError("Channel ID is required", nil)
		}

		data := struct {
			Name        string `json:"name"`
			Description string `json:"description"`
		}{}
		if err := e.BindBody(&data); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if data.Name == "" {
			return e.BadRequestError("Bot name is required", nil)
		}

		// Verify channel exists
		_, err := e.App.FindRecordById("channels", channelId)
		if err != nil {
			return e.NotFoundError("Channel not found", err)
		}

		// Generate secure token
		token, err := generateBotToken()
		if err != nil {
			return e.InternalServerError("Failed to generate bot token", err)
		}

		// Create bot record
		collection, err := e.App.FindCollectionByNameOrId("bots")
		if err != nil {
			return e.InternalServerError("Failed to find bots collection", err)
		}

		record := core.NewRecord(collection)
		record.Set("name", data.Name)
		record.Set("description", data.Description)
		record.Set("channel", channelId)
		record.Set("token", token)
		record.Set("enabled", true)

		if err := e.App.Save(record); err != nil {
			return e.InternalServerError("Failed to create bot", err)
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"id":          record.Id,
			"name":        record.GetString("name"),
			"description": record.GetString("description"),
			"token":       record.GetString("token"),
			"enabled":     record.GetBool("enabled"),
			"created":     record.GetDateTime("created").Time(),
		})
	})

	// Update bot
	se.Router.PATCH("/api/bots/{id}", func(e *core.RequestEvent) error {
		id := e.Request.PathValue("id")
		if id == "" {
			return e.BadRequestError("Bot ID is required", nil)
		}

		record, err := e.App.FindRecordById("bots", id)
		if err != nil {
			return e.NotFoundError("Bot not found", err)
		}

		data := struct {
			Description *string `json:"description"`
			Enabled     *bool   `json:"enabled"`
		}{}
		if err := e.BindBody(&data); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if data.Description != nil {
			record.Set("description", *data.Description)
		}
		if data.Enabled != nil {
			record.Set("enabled", *data.Enabled)
		}

		if err := e.App.Save(record); err != nil {
			return e.InternalServerError("Failed to update bot", err)
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"id":          record.Id,
			"name":        record.GetString("name"),
			"description": record.GetString("description"),
			"enabled":     record.GetBool("enabled"),
		})
	})

	// Delete bot
	se.Router.DELETE("/api/bots/{id}", func(e *core.RequestEvent) error {
		id := e.Request.PathValue("id")
		if id == "" {
			return e.BadRequestError("Bot ID is required", nil)
		}

		record, err := e.App.FindRecordById("bots", id)
		if err != nil {
			return e.NotFoundError("Bot not found", err)
		}

		if err := e.App.Delete(record); err != nil {
			return e.InternalServerError("Failed to delete bot", err)
		}

		return e.JSON(http.StatusOK, map[string]string{"status": "deleted"})
	})

	// Regenerate bot token
	se.Router.POST("/api/bots/{id}/regenerate-token", func(e *core.RequestEvent) error {
		id := e.Request.PathValue("id")
		if id == "" {
			return e.BadRequestError("Bot ID is required", nil)
		}

		record, err := e.App.FindRecordById("bots", id)
		if err != nil {
			return e.NotFoundError("Bot not found", err)
		}

		// Generate new token
		token, err := generateBotToken()
		if err != nil {
			return e.InternalServerError("Failed to generate bot token", err)
		}

		record.Set("token", token)
		if err := e.App.Save(record); err != nil {
			return e.InternalServerError("Failed to update bot token", err)
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"id":    record.Id,
			"token": record.GetString("token"),
		})
	})

	// Bot message sending endpoint (with HTTP header authentication)
	se.Router.POST("/api/bot/message", func(e *core.RequestEvent) error {
		// Extract token from Authorization header
		authHeader := e.Request.Header.Get("Authorization")
		if authHeader == "" {
			return e.UnauthorizedError("Missing Authorization header", nil)
		}

		// Expected format: "Bearer <token>"
		token := strings.TrimPrefix(authHeader, "Bearer ")
		if token == authHeader || token == "" {
			return e.UnauthorizedError("Invalid Authorization header format", nil)
		}

		// Find bot by token
		botRecords, err := e.App.FindRecordsByFilter(
			"bots",
			"token = {:token} && enabled = true",
			"",
			1,
			0,
			map[string]interface{}{"token": token},
		)
		if err != nil || len(botRecords) == 0 {
			return e.UnauthorizedError("Invalid bot token", nil)
		}

		bot := botRecords[0]
		channelId := bot.GetString("channel")

		// Parse message data
		data := struct {
			Content string `json:"content"`
		}{}
		if err := e.BindBody(&data); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if data.Content == "" {
			return e.BadRequestError("Message content is required", nil)
		}

		// Create and publish message
		msg := nats.Message{
			ID:        uuid.New().String(),
			Channel:   channelId,
			Nickname:  bot.GetString("name"), // Use bot name as nickname
			Content:   data.Content,
			Timestamp: time.Now(),
		}

		if err := natsManager.PublishMessage(msg); err != nil {
			return e.BadRequestError("Failed to send message", err)
		}

		return e.JSON(http.StatusOK, msg)
	})

	// Hook to handle chat_attachments creation (auth + metadata)
	se.App.OnRecordCreateRequest("chat_attachments").BindFunc(func(e *core.RecordRequestEvent) error {
		// 1. Verify authentication using custom signature
		if _, err := auth.VerifyRequest(e.App, e.Request); err != nil {
			return err
		}

		// 2. Extract file metadata and populate record fields
		// PocketBase handles the file upload to "file" field automatically.
		// We just need to populate the extra metadata fields we added.
		file, header, err := e.Request.FormFile("file")
		if err == nil {
			defer file.Close()
			// Only set if empty (though for create they are likely empty)
			if e.Record.GetString("original_filename") == "" {
				e.Record.Set("original_filename", header.Filename)
			}
			if e.Record.GetString("filename") == "" {
				e.Record.Set("filename", header.Filename)
			}
			if e.Record.GetFloat("size") == 0 {
				e.Record.Set("size", float64(header.Size))
			}
			if e.Record.GetString("mime_type") == "" {
				e.Record.Set("mime_type", header.Header.Get("Content-Type"))
			}
		}

		return e.Next()
	})

	// Edit message API endpoint (only for persisted messages in persistent channels)
	se.Router.PATCH("/api/messages/{messageId}", func(e *core.RequestEvent) error {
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
	})

	// Delete/Recall message API endpoint (only for persisted messages in persistent channels)
	se.Router.DELETE("/api/messages/{messageId}", func(e *core.RequestEvent) error {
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
	})
}

func parseLimit(raw string, defaultLimit int) int {
	if raw == "" {
		return defaultLimit
	}

	if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
		return parsed
	}

	return defaultLimit
}

func fetchPersistedMessages(app core.App, channelId string, limit int) ([]nats.Message, error) {
	if limit <= 0 {
		limit = 50
	}

	filter := ""
	filterArgs := map[string]interface{}{}
	if channelId != "" {
		filter = "channel = {:channelId}"
		filterArgs["channelId"] = channelId
	}

	records, err := app.FindRecordsByFilter(
		"chat_messages",
		filter,
		"-timestamp",
		limit,
		0,
		filterArgs,
	)
	if err != nil {
		return nil, err
	}

	messages := make([]nats.Message, 0, len(records))
	for i := len(records) - 1; i >= 0; i-- {
		record := records[i]
		timestamp := record.GetDateTime("timestamp")
		messages = append(messages, nats.Message{
			ID:        record.GetString("message_id"),
			Channel:   record.GetString("channel"),
			Nickname:  record.GetString("nickname"),
			Content:   record.GetString("content"),
			Timestamp: timestamp.Time(),
			Pubkey:    record.GetString("pubkey"),
			Signature: record.GetString("signature"),
		})
	}

	return messages, nil
}

// generateBotToken generates a secure random token for bot authentication
func generateBotToken() (string, error) {
	bytes := make([]byte, 32) // 256-bit token
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	return hex.EncodeToString(bytes), nil
}
