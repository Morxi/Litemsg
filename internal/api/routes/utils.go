package routes

import (
	"crypto/rand"
	"encoding/hex"
	"log"
	"strconv"
	"time"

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

// parseOffset parses an offset parameter with a default value
func parseOffset(raw string, defaultOffset int) int {
	if raw == "" {
		return defaultOffset
	}

	if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
		return parsed
	}

	return defaultOffset
}

// fetchPersistedMessages retrieves persisted messages from the database
// fetchPersistedMessagesWithOffset is deprecated - insecure name fallback, use fetchPersistedMessagesByID instead
func fetchPersistedMessagesWithOffset(app core.App, channelIdentifier string, limit int, offset int) ([]nats.Message, error) {
	// This function is deprecated but kept for backward compatibility
	// Try to find channel by ID first
	channel, err := app.FindRecordById("channels", channelIdentifier)
	if err != nil {
		// If not found by ID, try to find by name (insecure - use fetchPersistedMessagesByID instead)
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
		channel = records[0]
	}

	// Use the secure function with the channel ID
	return fetchPersistedMessagesByID(app, channel.Id, limit, offset)
}

// fetchPersistedMessages is deprecated - use fetchPersistedMessagesByID for security
func fetchPersistedMessages(app core.App, channelIdentifier string, limit int) ([]nats.Message, error) {
	return fetchPersistedMessagesWithOffset(app, channelIdentifier, limit, 0)
}

// fetchPersistedMessagesWithOffset is deprecated - insecure name fallback, use fetchPersistedMessagesByID instead

// fetchPersistedMessagesByID retrieves persisted messages from the database by channel ID (secure version)
func fetchPersistedMessagesByID(app core.App, channelId string, limit int, offset int) ([]nats.Message, error) {
	if limit <= 0 {
		limit = 50
	}

	// Use native SQL query for proper sorting and performance
	// Order by timestamp DESC, then by NATS sequence DESC for proper ordering within same second
	query := `
		SELECT message_id, channel, content, timestamp,
		       sender_pubkey, signature, nats_sequence, sender_nickname
		FROM channel_messages
		WHERE channel = {:channelId} AND archived = false
		ORDER BY timestamp DESC, nats_sequence DESC
		LIMIT {:limit} OFFSET {:offset}
	`

	var results []struct {
		MessageId      string    `db:"message_id"`
		Channel        string    `db:"channel"`
		Content        string    `db:"content"`
		Timestamp      string    `db:"timestamp"`
		SenderPubkey   string    `db:"sender_pubkey"`
		Signature      string    `db:"signature"`
		NatsSequence   int64     `db:"nats_sequence"`
		SenderNickname string    `db:"sender_nickname"`
	}

	err := app.DB().NewQuery(query).
		Bind(map[string]interface{}{
			"channelId": channelId,
			"limit":     limit,
			"offset":    offset,
		}).
		All(&results)

	if err != nil {
		return nil, err
	}

	// If no results found, return empty array instead of error
	if len(results) == 0 {
		return []nats.Message{}, nil
	}

	messages := make([]nats.Message, 0, len(results))
	for _, row := range results {
		nickname := row.SenderNickname

		// 如果没有昵称，尝试从用户表获取
		if nickname == "" && row.SenderPubkey != "" {
			if user, err := app.FindRecordsByFilter("chat_users", "pubkey = {:pubkey}", "", 1, 0, map[string]interface{}{"pubkey": row.SenderPubkey}); err == nil && len(user) > 0 {
				nickname = user[0].GetString("nickname")
			}
		}

		// Parse timestamp - PocketBase database format
		log.Printf("[Utils] Parsing timestamp '%s' for message %s", row.Timestamp, row.MessageId)
		parsedTime, err := time.Parse("2006-01-02 15:04:05.000Z", row.Timestamp)
		if err != nil {
			// Log the error and use current time as fallback
			log.Printf("[Utils] Failed to parse timestamp '%s' for message %s: %v", row.Timestamp, row.MessageId, err)
			parsedTime = time.Now()
		} else {
			log.Printf("[Utils] Successfully parsed timestamp '%s' to '%v' for message %s", row.Timestamp, parsedTime, row.MessageId)
		}

		messages = append(messages, nats.Message{
			ID:        row.MessageId,
			Channel:   row.Channel,
			Nickname:  nickname,
			Content:   row.Content,
			Timestamp: parsedTime,
			Pubkey:    row.SenderPubkey,
			Signature: row.Signature,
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
