package dto

import (
	"time"
)

// SendMessageRequest represents the request to send a message
type SendMessageRequest struct {
	Channel       string `json:"channel" binding:"required" example:"general"`
	Content       string `json:"content" binding:"required" example:"Hello, world!"`
	MessageID     string `json:"message_id" example:"msg_123"`
	Timestamp     int64  `json:"timestamp" binding:"required" example:"1234567890"`
	MessagePubkey string `json:"message_pubkey" binding:"required" example:"ed25519-pubkey"`
	MessageSig    string `json:"message_signature" binding:"required" example:"hex-signature"`
}

// MessageResponse represents a message in the response
type MessageResponse struct {
	ID        string `json:"id" example:"msg_123"`
	Channel   string `json:"channel" example:"general"`
	Nickname  string `json:"nickname" example:"Alice"`
	Content   string `json:"content" example:"Hello, world!"`
	Timestamp int64  `json:"timestamp" example:"1234567890"`
	Pubkey    string `json:"pubkey" example:"ed25519-pubkey"`
	Signature string `json:"signature" example:"hex-signature"`
}

// PersistedMessageResponse represents a persisted message with additional metadata
type PersistedMessageResponse struct {
	ID        string    `json:"id" example:"msg_123"`
	Channel   string    `json:"channel" example:"general"`
	MessageID string    `json:"message_id" example:"uuid-msg-id"`
	Nickname  string    `json:"nickname" example:"Alice"`
	Content   string    `json:"content" example:"Hello, world!"`
	Timestamp time.Time `json:"timestamp" example:"2025-01-01T12:00:00Z"`
	Pubkey    string    `json:"pubkey" example:"ed25519-pubkey"`
	Signature string    `json:"signature" example:"hex-signature"`
	Edited    bool      `json:"edited" example:"false"`
	EditedAt  time.Time `json:"edited_at,omitempty" example:"2025-01-01T13:00:00Z"`
}

// EditMessageRequest represents the request to edit a message
type EditMessageRequest struct {
	Content string `json:"content" binding:"required" example:"Updated message content"`
}

// DeleteMessageResponse represents the response after deleting a message
type DeleteMessageResponse struct {
	ID      string `json:"id" example:"msg_123"`
	Status  string `json:"status" example:"deleted"`
	Channel string `json:"channel" example:"general"`
}

// ArchiveStats represents archive statistics
type ArchiveStats struct {
	TotalMessages   int64 `json:"total_messages" example:"1000"`
	ArchivedMessages int   `json:"archived_messages" example:"200"`
	ActiveMessages   int64 `json:"active_messages" example:"800"`
}
