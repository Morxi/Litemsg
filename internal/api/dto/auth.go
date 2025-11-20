package dto

import "time"

// RegisterRequest represents the request body for user registration
type RegisterRequest struct {
	Pubkey    string `json:"pubkey" binding:"required" example:"your-ed25519-public-key"`
	Signature string `json:"signature" binding:"required" example:"hex-encoded-signature"`
	Timestamp int64  `json:"timestamp" binding:"required" example:"1234567890"`
}

// RegisterResponse represents the response after successful registration
type RegisterResponse struct {
	ID       string `json:"id" example:"record_123"`
	Pubkey   string `json:"pubkey" example:"your-ed25519-public-key"`
	Nickname string `json:"nickname" example:"user123"`
}

// UserInfoResponse represents the user information response
type UserInfoResponse struct {
	ID       string    `json:"id" example:"record_123"`
	Nickname string    `json:"nickname" example:"Alice"`
	Pubkey   string    `json:"pubkey" example:"ed25519-pubkey"`
	IsAdmin  bool      `json:"is_admin" example:"false"`
	Avatar   string    `json:"avatar" example:"avatar.jpg"`
	Created  time.Time `json:"created" example:"2025-01-01T12:00:00Z"`
}

// UpdateNicknameRequest represents the request to update user nickname
type UpdateNicknameRequest struct {
	Nickname string `json:"nickname" binding:"required,max=50" example:"NewNickname"`
}

// PublicUserInfoResponse represents public user information
type PublicUserInfoResponse struct {
	ID       string    `json:"id" example:"record_123"`
	Nickname string    `json:"nickname" example:"Bob"`
	Pubkey   string    `json:"pubkey" example:"ed25519-pubkey"`
	IsAdmin  bool      `json:"is_admin" example:"false"`
	Avatar   string    `json:"avatar" example:"avatar.jpg"`
	Created  time.Time `json:"created" example:"2025-01-01T12:00:00Z"`
}
