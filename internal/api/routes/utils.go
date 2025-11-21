package routes

import (
	"crypto/rand"
	"encoding/hex"
	"strconv"

	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

// parseLimit parses a limit parameter with a default value
func parseLimit(raw string, defaultLimit int) int {
	if raw == "" {
		return defaultLimit
	}

	if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
		return parsed
	}

	return defaultLimit
}

// fetchPersistedMessages retrieves persisted messages from the database
func fetchPersistedMessages(app core.App, channelIdentifier string, limit int) ([]nats.Message, error) {
	if limit <= 0 {
		limit = 50
	}

	// First, find the channel record by ID or name
	var channelRecord *core.Record
	var err error

	// Try to find by ID first
	channelRecord, err = app.FindRecordById("channels", channelIdentifier)
	if err != nil {
		// If not found by ID, try to find by name
		records, err := app.FindRecordsByFilter(
			"channels",
			"name = {:name}",
			"",
			1,
			0,
			map[string]interface{}{"name": channelIdentifier},
		)
		if err != nil || len(records) == 0 {
			return nil, nil // Channel not found, return empty result
		}
		channelRecord = records[0]
	}

	// Use the channel ID for querying messages
	channelId := channelRecord.Id

	records, err := app.FindRecordsByFilter(
		"chat_messages",
		"channel = {:channelId}",
		"-timestamp",
		limit,
		0,
		map[string]interface{}{"channelId": channelId},
	)
	if err != nil {
		return nil, err
	}

	messages := make([]nats.Message, 0, len(records))
	for i := len(records) - 1; i >= 0; i-- {
		record := records[i]
		timestamp := record.GetDateTime("timestamp")
		// If user_id is present, fetch latest nickname
		nickname := record.GetString("nickname")
		userID := record.GetString("user_id")
		if userID != "" {
			if user, err := app.FindRecordById("chat_users", userID); err == nil {
				nickname = user.GetString("nickname")
			}
		}

		messages = append(messages, nats.Message{
			ID:        record.GetString("message_id"),
			Channel:   record.GetString("channel"),
			Nickname:  nickname,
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
