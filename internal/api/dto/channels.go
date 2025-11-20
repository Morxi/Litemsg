package dto

import (
	"time"
)

// CreateChannelRequest represents the request to create a new channel
type CreateChannelRequest struct {
	Name               string `json:"name" binding:"required,max=100" example:"general"`
	Description        string `json:"description" example:"General discussion channel"`
	PersistMessages    *bool  `json:"persist_messages" example:"true"`
	MaxAgeDays         *int   `json:"max_age_days" example:"7"`
	MaxMsgs            *int   `json:"max_msgs" example:"1000"`
	AllowGuestMessages *bool  `json:"allow_guest_messages" example:"true"`
	AllowGuestUploads  *bool  `json:"allow_guest_uploads" example:"true"`
	IsPrivate          *bool  `json:"is_private" example:"false"`
}

// ChannelResponse represents a channel in the response
type ChannelResponse struct {
	ID               string    `json:"id" example:"channel_123"`
	Name             string    `json:"name" example:"general"`
	Description      string    `json:"description" example:"General discussion"`
	PersistMessages  bool      `json:"persist_messages" example:"true"`
	MessageCount     int       `json:"message_count" example:"42"`
	AllowGuestMessages bool    `json:"allow_guest_messages" example:"true"`
	AllowGuestUploads  bool    `json:"allow_guest_uploads" example:"true"`
	IsPrivate         bool     `json:"is_private" example:"false"`
	Created          time.Time `json:"created" example:"2025-01-01T12:00:00Z"`
}

// UpdateChannelRequest represents the request to update a channel
type UpdateChannelRequest struct {
	Description        *string `json:"description" example:"Updated description"`
	PersistMessages    *bool   `json:"persist_messages" example:"true"`
	Active             *bool   `json:"active" example:"true"`
	AllowGuestMessages *bool   `json:"allow_guest_messages" example:"true"`
	AllowGuestUploads  *bool   `json:"allow_guest_uploads" example:"true"`
	IsPrivate          *bool   `json:"is_private" example:"false"`
}

// StatusResponse represents a simple status response
type StatusResponse struct {
	Status string `json:"status" example:"success"`
}
