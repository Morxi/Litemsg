package dto

import (
	"time"
)

// CreateBotRequest represents the request to create a bot
type CreateBotRequest struct {
	Name        string `json:"name" binding:"required,max=100" example:"MyBot"`
	Description string `json:"description" example:"A helpful bot"`
}

// BotResponse represents a bot in the response
type BotResponse struct {
	ID          string    `json:"id" example:"bot_123"`
	Name        string    `json:"name" example:"MyBot"`
	Description string    `json:"description" example:"A helpful bot"`
	Token       string    `json:"token" example:"secure-token"`
	Enabled     bool      `json:"enabled" example:"true"`
	Created     time.Time `json:"created" example:"2025-01-01T12:00:00Z"`
}

// UpdateBotRequest represents the request to update a bot
type UpdateBotRequest struct {
	Description *string `json:"description" example:"Updated description"`
	Enabled     *bool   `json:"enabled" example:"true"`
}

// BotTokenResponse represents the response after regenerating a bot token
type BotTokenResponse struct {
	ID    string `json:"id" example:"bot_123"`
	Token string `json:"token" example:"new-secure-token"`
}

// BotMessageRequest represents the request for a bot to send a message
type BotMessageRequest struct {
	Content string `json:"content" binding:"required" example:"Bot message"`
}

// DeleteBotResponse represents the response after deleting a bot
type DeleteBotResponse struct {
	Status string `json:"status" example:"deleted"`
}
