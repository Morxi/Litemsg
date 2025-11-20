package dto

import (
	"time"
)

// ChannelMember represents a channel member
type ChannelMember struct {
	ID        string    `json:"id" example:"mem_123"`
	UserID    string    `json:"user_id" example:"user_456"`
	Nickname  string    `json:"nickname" example:"Alice"`
	Avatar    string    `json:"avatar" example:"avatar.jpg"`
	Role      string    `json:"role" example:"member"`
	JoinedAt  time.Time `json:"joined_at" example:"2025-01-01T12:00:00Z"`
}

// RemoveMemberResponse represents the response after removing a member
type RemoveMemberResponse struct {
	Status string `json:"status" example:"removed"`
}
