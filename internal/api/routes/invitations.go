package routes

import (
	"time"

	"github.com/google/uuid"
	"github.com/morxi/NiteChat/internal/auth"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

func RegisterInvitationRoutes(se *core.ServeEvent) {
	// Generate invitation link (admin only)
	se.Router.POST("/api/channels/{id}/invites", GenerateInvitation)

	// Accept invitation
	se.Router.POST("/api/invites/{code}/accept", AcceptInvitation)
}

// GenerateInvitation creates a new invitation for a channel
// @Summary Generate channel invitation
// @Description Create a new invitation link for a channel (admin only)
// @Tags invitations
// @Accept json
// @Produce json
// @Param id path string true "Channel ID"
// @Param body body object true "Invitation details"
// @Param body.max_uses body int false "Maximum number of uses (0 for unlimited)" example(5)
// @Param body.expires_in body string false "Expiration duration (e.g., 24h, 7d)" example("24h")
// @Success 200 {object} map[string]interface{} "{\"code\": \"uuid\", \"url\": \"/invite/uuid\"}"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/channels/{id}/invites [post]
func GenerateInvitation(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	channelId := e.Request.PathValue("id")
	if channelId == "" {
		return e.BadRequestError("Channel ID is required", nil)
	}

	// Verify user is admin
	if err := auth.RequireAdmin()(e); err != nil {
		return err
	}

	data := struct {
		MaxUses   int    `json:"max_uses"`
		ExpiresIn string `json:"expires_in"` // e.g. "24h", "7d"
	}{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	// Generate unique code
	code := uuid.New().String()

	inviteCollection, err := e.App.FindCollectionByNameOrId("channel_invitations")
	if err != nil {
		return e.InternalServerError("Failed to find invitations collection", err)
	}

	// Find creator user
	pubkey := auth.GetAuthPubkey(e)
	users, _ := e.App.FindRecordsByFilter("chat_users", "pubkey = {:pubkey}", "", 1, 0, map[string]interface{}{"pubkey": pubkey})
	var userId string
	if len(users) > 0 {
		userId = users[0].Id
	}

	record := core.NewRecord(inviteCollection)
	record.Set("channel", channelId)
	record.Set("code", code)
	record.Set("uses", 0)
	record.Set("max_uses", data.MaxUses)
	record.Set("created_by", userId)

	if data.ExpiresIn != "" {
		duration, err := time.ParseDuration(data.ExpiresIn)
		if err == nil {
			expiresAt := time.Now().Add(duration)
			date, _ := types.ParseDateTime(expiresAt)
			record.Set("expires_at", date)
		}
	}

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to create invitation", err)
	}

	return e.JSON(200, map[string]interface{}{
		"code": code,
		"url":  "/invite/" + code,
	})
}

// AcceptInvitation allows a user to join a channel using an invitation code
// @Summary Accept channel invitation
// @Description Join a channel using an invitation code
// @Tags invitations
// @Accept json
// @Produce json
// @Param code path string true "Invitation code"
// @Success 200 {object} map[string]string "{\"message\": \"Joined channel successfully\", \"channelId\": \"channel_id\"}"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/invites/{code}/accept [post]
func AcceptInvitation(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	code := e.Request.PathValue("code")
	if code == "" {
		return e.BadRequestError("Invitation code is required", nil)
	}

	// Find invitation
	invites, err := e.App.FindRecordsByFilter("channel_invitations", "code = {:code}", "", 1, 0, map[string]interface{}{"code": code})
	if err != nil || len(invites) == 0 {
		return e.NotFoundError("Invitation not found", nil)
	}
	invite := invites[0]

	// Check expiration
	expiresAt := invite.GetDateTime("expires_at").Time()
	if !expiresAt.IsZero() && time.Now().After(expiresAt) {
		return e.BadRequestError("Invitation expired", nil)
	}

	// Check max uses
	maxUses := invite.GetInt("max_uses")
	uses := invite.GetInt("uses")
	if maxUses > 0 && uses >= maxUses {
		return e.BadRequestError("Invitation limit reached", nil)
	}

	// Get user
	pubkey := auth.GetAuthPubkey(e)
	users, err := e.App.FindRecordsByFilter("chat_users", "pubkey = {:pubkey}", "", 1, 0, map[string]interface{}{"pubkey": pubkey})
	if err != nil || len(users) == 0 {
		return e.UnauthorizedError("User profile not found", nil)
	}
	userId := users[0].Id
	channelId := invite.GetString("channel")

	// Check if already member
	members, _ := e.App.FindRecordsByFilter("channel_members", "channel = {:channel} && user = {:user}", "", 1, 0, map[string]interface{}{"channel": channelId, "user": userId})
	if len(members) > 0 {
		return e.JSON(200, map[string]string{"message": "Already a member"})
	}

	// Add member
	memberCollection, _ := e.App.FindCollectionByNameOrId("channel_members")
	member := core.NewRecord(memberCollection)
	member.Set("channel", channelId)
	member.Set("user", userId)
	member.Set("role", "member") // Default role

	if err := e.App.Save(member); err != nil {
		return e.InternalServerError("Failed to join channel", err)
	}

	// Increment uses
	invite.Set("uses", uses+1)
	e.App.Save(invite)

	return e.JSON(200, map[string]string{"message": "Joined channel successfully", "channelId": channelId})
}
