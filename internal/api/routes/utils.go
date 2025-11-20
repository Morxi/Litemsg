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
