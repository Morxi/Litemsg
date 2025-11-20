package dto

import (
	"time"
)

// GenerateInvitationRequest represents the request to generate an invitation
type GenerateInvitationRequest struct {
	MaxUses   int    `json:"max_uses" example:"10"`
	ExpiresIn string `json:"expires_in" example:"24h"`
}

// InvitationResponse represents an invitation
type InvitationResponse struct {
	Code      string    `json:"code" example:"uuid-invite-code"`
	URL       string    `json:"url" example:"/invite/uuid-invite-code"`
}

// AcceptInvitationResponse represents the response after accepting an invitation
type AcceptInvitationResponse struct {
	Message    string `json:"message" example:"Joined channel successfully"`
	ChannelId  string `json:"channelId" example:"channel_123"`
}

// ChannelInvitation represents the invitation record
type ChannelInvitation struct {
	ID        string    `json:"id" example:"inv_123"`
	Channel   string    `json:"channel" example:"channel_123"`
	Code      string    `json:"code" example:"uuid-invite-code"`
	Uses      int       `json:"uses" example:"0"`
	MaxUses   int       `json:"max_uses" example:"10"`
	ExpiresAt time.Time `json:"expires_at" example:"2025-01-02T12:00:00Z"`
	CreatedBy string    `json:"created_by" example:"user_123"`
}
