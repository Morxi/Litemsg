package routes

import (
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

func RegisterBotRoutes(se *core.ServeEvent, natsManager *nats.Manager) {
	// Get all bots for a specific channel
	se.Router.GET("/api/channels/{id}/bots", ListChannelBots)

	// Create a new bot for a channel
	se.Router.POST("/api/channels/{id}/bots", func(e *core.RequestEvent) error {
		return CreateBot(e, natsManager)
	})

	// Update bot
	se.Router.PATCH("/api/bots/{id}", UpdateBot)

	// Delete bot
	se.Router.DELETE("/api/bots/{id}", DeleteBot)

	// Regenerate bot token
	se.Router.POST("/api/bots/{id}/regenerate-token", RegenerateBotToken)

	// Bot message sending endpoint (with HTTP header authentication)
	se.Router.POST("/api/bot/message", func(e *core.RequestEvent) error {
		return BotSendMessage(e, natsManager)
	})
}

// ListChannelBots returns all bots for a channel
// @Summary List channel bots
// @Description Get all bots registered for a specific channel
// @Tags bots
// @Accept json
// @Produce json
// @Param id path string true "Channel ID"
// @Success 200 {array} object "Array of bot objects with id, name, description, token, enabled, and created fields"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels/{id}/bots [get]
func ListChannelBots(e *core.RequestEvent) error {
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
}

// CreateBot handles creating a new bot
// @Summary Create a bot
// @Description Create a new bot for a channel
// @Tags bots
// @Accept json
// @Produce json
// @Param id path string true "Channel ID"
// @Param body.body.name body string true "Bot name" example("Notification Bot")
// @Param body.body.description body string false "Bot description" example("Sends notifications to the channel")
// @Success 200 {object} object "Bot details with generated token"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels/{id}/bots [post]
func CreateBot(e *core.RequestEvent, natsManager *nats.Manager) error {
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
}

// UpdateBot updates bot information
// @Summary Update bot
// @Description Update bot information (name cannot be changed)
// @Tags bots
// @Accept json
// @Produce json
// @Param id path string true "Bot ID"
// @Param body.body.description body string false "New description" example("Updated description")
// @Param body.body.enabled body boolean false "Enable/disable bot" example(true)
// @Success 200 {object} object "Updated bot details"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/bots/{id} [patch]
func UpdateBot(e *core.RequestEvent) error {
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
}

// DeleteBot deletes a bot
// @Summary Delete bot
// @Description Delete a bot permanently
// @Tags bots
// @Accept json
// @Produce json
// @Param id path string true "Bot ID"
// @Success 200 {object} map[string]string "{\"status\": \"deleted\"}"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/bots/{id} [delete]
func DeleteBot(e *core.RequestEvent) error {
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
}

// RegenerateBotToken regenerates the authentication token for a bot
// @Summary Regenerate bot token
// @Description Generate a new authentication token for a bot (old token will be invalidated)
// @Tags bots
// @Accept json
// @Produce json
// @Param id path string true "Bot ID"
// @Success 200 {object} object "Bot ID and new token"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/bots/{id}/regenerate-token [post]
func RegenerateBotToken(e *core.RequestEvent) error {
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
}

// BotSendMessage allows a bot to send a message using token authentication
// @Summary Bot send message
// @Description Allow a bot to send a message to its configured channel using Bearer token authentication
// @Tags bots
// @Accept json
// @Produce json
// @Param Authorization header string true "Bearer token" example("Bearer your-bot-token")
// @Param body.body.content body string true "Message content" example("Hello from bot!")
// @Success 200 {object} map[string]interface{} "Sent message details"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/bot/message [post]
func BotSendMessage(e *core.RequestEvent, natsManager *nats.Manager) error {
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
}
