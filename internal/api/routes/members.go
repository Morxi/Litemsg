package routes

import (
	"github.com/morxi/NiteChat/internal/auth"
	"github.com/pocketbase/pocketbase/core"
)

func RegisterMemberRoutes(se *core.ServeEvent) {
	// Get members of a channel
	se.Router.GET("/api/channels/{id}/members", ListChannelMembers)

	// Remove member (kick)
	se.Router.DELETE("/api/channels/{id}/members/{userId}", RemoveMember)
}

// ListChannelMembers returns the member list for a channel
// @Summary List channel members
// @Description Get the list of members for a specific channel
// @Tags members
// @Accept json
// @Produce json
// @Param id path string true "Channel ID"
// @Success 200 {array} object "Array of member objects with id, user_id, nickname, avatar, role, and joined_at fields"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/channels/{id}/members [get]
func ListChannelMembers(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	channelId := e.Request.PathValue("id")

	// Verify access: either admin or member of the channel
	// ... (Access check logic) ...

	members, err := e.App.FindRecordsByFilter("channel_members", "channel = {:channel}", "-created", 0, 0, map[string]interface{}{"channel": channelId})
	if err != nil {
		return e.InternalServerError("Failed to fetch members", err)
	}

	// Expand user details
	response := make([]map[string]interface{}, 0, len(members))
	for _, m := range members {
		userId := m.GetString("user")
		user, err := e.App.FindRecordById("chat_users", userId)
		if err == nil {
			response = append(response, map[string]interface{}{
				"id":        m.Id,
				"user_id":   userId,
				"nickname":  user.GetString("nickname"),
				"avatar":    user.GetString("avatar"),
				"role":      m.GetString("role"),
				"joined_at": m.GetDateTime("created").Time(),
			})
		}
	}

	return e.JSON(200, response)
}

// RemoveMember removes a member from a channel
// @Summary Remove channel member
// @Description Remove (kick) a member from a channel (admin only)
// @Tags members
// @Accept json
// @Produce json
// @Param id path string true "Channel ID"
// @Param userId path string true "User ID of member to remove"
// @Success 200 {object} map[string]string "{\"status\": \"removed\"}"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/channels/{id}/members/{userId} [delete]
func RemoveMember(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Require admin for now
	if err := auth.RequireAdmin()(e); err != nil {
		return err
	}

	channelId := e.Request.PathValue("id")
	userId := e.Request.PathValue("userId")

	// Find membership
	members, err := e.App.FindRecordsByFilter("channel_members", "channel = {:channel} && user = {:user}", "", 1, 0, map[string]interface{}{"channel": channelId, "user": userId})
	if err != nil || len(members) == 0 {
		return e.NotFoundError("Member not found", nil)
	}

	if err := e.App.Delete(members[0]); err != nil {
		return e.InternalServerError("Failed to remove member", err)
	}

	return e.JSON(200, map[string]string{"status": "removed"})
}
