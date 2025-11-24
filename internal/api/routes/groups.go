package routes

import (
	"log"
	"net/http"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/pocketbase/pocketbase/core"
)

// RegisterGroupRoutes registers group-related API routes
func RegisterGroupRoutes(se *core.ServeEvent) {
	// Create a new group channel
	se.Router.POST("/api/groups", func(e *core.RequestEvent) error {
		return CreateGroup(e)
	})

	// Join a group channel
	se.Router.POST("/api/groups/{groupId}/join", func(e *core.RequestEvent) error {
		return JoinGroup(e)
	})

	// Leave a group channel
	se.Router.POST("/api/groups/{groupId}/leave", func(e *core.RequestEvent) error {
		return LeaveGroup(e)
	})

	// Get group members
	se.Router.GET("/api/groups/{groupId}/members", func(e *core.RequestEvent) error {
		return GetGroupMembers(e)
	})

	// Invite user to group
	se.Router.POST("/api/groups/{groupId}/invite", func(e *core.RequestEvent) error {
		return InviteToGroup(e)
	})

	// Kick user from group (group owner/admin only)
	se.Router.DELETE("/api/groups/{groupId}/members/{userId}", func(e *core.RequestEvent) error {
		return KickFromGroup(e)
	})
}

// CreateGroup creates a new group channel
// @Summary Create a group
// @Description Create a new group channel with enhanced permissions
// @Tags groups
// @Accept json
// @Produce json
// @Param body body object true "Group details: { name, description, max_members, require_auth_to_send, allowed_senders }"
// @Success 200 {object} core.Record "Created group channel"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/groups [post]
func CreateGroup(e *core.RequestEvent) error {
	// Verify authentication
	userRecord, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	data := struct {
		Name                string `json:"name" required:"true"`
		Description         string `json:"description"`
		MaxMembers          int    `json:"max_members"`
		RequireAuthToSend   bool   `json:"require_auth_to_send"`
		AllowedSenders      string `json:"allowed_senders"`
		AllowGuestMessages  bool   `json:"allow_guest_messages"`
		AllowGuestUploads   bool   `json:"allow_guest_uploads"`
		PersistMessages     bool   `json:"persist_messages"`
		IsPrivate           bool   `json:"is_private"`
	}{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if data.Name == "" {
		return e.BadRequestError("Group name is required", nil)
	}

	// Validate allowed_senders
	validSenders := map[string]bool{"all": true, "members": true, "admins": true, "owners": true}
	if data.AllowedSenders == "" {
		data.AllowedSenders = "members" // Default for groups
	}
	if !validSenders[data.AllowedSenders] {
		return e.BadRequestError("Invalid allowed_senders value", nil)
	}

	// Set defaults
	if data.MaxMembers == 0 {
		data.MaxMembers = 50 // Default max members for groups
	}
	if !data.RequireAuthToSend {
		data.RequireAuthToSend = true // Groups require auth by default
	}

	// Get channels collection
	channelCollection, err := e.App.FindCollectionByNameOrId("channels")
	if err != nil {
		return e.InternalServerError("Channels collection not found", err)
	}

	// Create group channel
	record := core.NewRecord(channelCollection)
	record.Set("name", data.Name)
	record.Set("description", data.Description)
	record.Set("type", "group")
	record.Set("persist_messages", data.PersistMessages)
	record.Set("active", true)
	record.Set("message_count", 0)
	record.Set("max_members", data.MaxMembers)
	record.Set("allow_guest_messages", data.AllowGuestMessages)
	record.Set("allow_guest_uploads", data.AllowGuestUploads)
	record.Set("is_private", data.IsPrivate)
	record.Set("require_auth_to_send", data.RequireAuthToSend)
	record.Set("allowed_senders", data.AllowedSenders)
	record.Set("created_by", userRecord.Id)

	if err := e.App.Save(record); err != nil {
		return e.InternalServerError("Failed to create group", err)
	}

	// Add creator as group owner
	memberCollection, err := e.App.FindCollectionByNameOrId("channel_members")
	if err != nil {
		return e.InternalServerError("Channel members collection not found", err)
	}

	memberRecord := core.NewRecord(memberCollection)
	memberRecord.Set("channel", record.Id)
	memberRecord.Set("user", userRecord.Id)
	memberRecord.Set("role", "owner")
	memberRecord.Set("sort_order", 0)

	if err := e.App.Save(memberRecord); err != nil {
		log.Printf("Warning: Failed to add creator as group owner: %v", err)
	}

	return e.JSON(http.StatusOK, record)
}

// JoinGroup adds a user to a group
// @Summary Join a group
// @Description Add the authenticated user to a group channel
// @Tags groups
// @Accept json
// @Produce json
// @Param groupId path string true "Group channel ID"
// @Success 200 {object} map[string]interface{} "Join success message"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 409 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/groups/{groupId}/join [post]
func JoinGroup(e *core.RequestEvent) error {
	// Verify authentication
	userRecord, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	groupId := e.Request.PathValue("groupId")
	if groupId == "" {
		return e.BadRequestError("Group ID is required", nil)
	}

	// Get the group channel
	groupChannel, err := e.App.FindRecordById("channels", groupId)
	if err != nil {
		return e.NotFoundError("Group not found", err)
	}

	// Check if it's a group channel
	if groupChannel.GetString("type") != "group" {
		return e.BadRequestError("This is not a group channel", nil)
	}

	// Check if user is already a member
	memberRecords, err := e.App.FindRecordsByFilter(
		"channel_members",
		"channel = {:channelId} && user = {:userId}",
		"",
		1,
		0,
		map[string]interface{}{
			"channelId": groupId,
			"userId":    userRecord.Id,
		},
	)
	if err == nil && len(memberRecords) > 0 {
		return e.BadRequestError("Already a member of this group", nil)
	}

	
	// Add user to group
	memberCollection, err := e.App.FindCollectionByNameOrId("channel_members")
	if err != nil {
		return e.InternalServerError("Channel members collection not found", err)
	}

	memberRecord := core.NewRecord(memberCollection)
	memberRecord.Set("channel", groupId)
	memberRecord.Set("user", userRecord.Id)
	memberRecord.Set("role", "member")
	memberRecord.Set("sort_order", 999) // Put new members at the bottom

	if err := e.App.Save(memberRecord); err != nil {
		return e.InternalServerError("Failed to join group", err)
	}

	// Update member count in channel
	currentCount := groupChannel.GetInt("member_count")
	groupChannel.Set("member_count", currentCount+1)
	if err := e.App.Save(groupChannel); err != nil {
		log.Printf("Warning: Failed to update group member count: %v", err)
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message": "Successfully joined group",
		"role":    "member",
	})
}

// LeaveGroup removes a user from a group
// @Summary Leave a group
// @Description Remove the authenticated user from a group channel
// @Tags groups
// @Accept json
// @Produce json
// @Param groupId path string true "Group channel ID"
// @Success 200 {object} map[string]interface{} "Leave success message"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/groups/{groupId}/leave [post]
func LeaveGroup(e *core.RequestEvent) error {
	// Verify authentication
	userRecord, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	groupId := e.Request.PathValue("groupId")
	if groupId == "" {
		return e.BadRequestError("Group ID is required", nil)
	}

	// Get the group channel
	groupChannel, err := e.App.FindRecordById("channels", groupId)
	if err != nil {
		return e.NotFoundError("Group not found", err)
	}

	// Find user's membership
	memberRecords, err := e.App.FindRecordsByFilter(
		"channel_members",
		"channel = {:channelId} && user = {:userId}",
		"",
		1,
		0,
		map[string]interface{}{
			"channelId": groupId,
			"userId":    userRecord.Id,
		},
	)
	if err != nil || len(memberRecords) == 0 {
		return e.NotFoundError("Not a member of this group", err)
	}

	memberRecord := memberRecords[0]

	// Check if user is the owner
	if memberRecord.GetString("role") == "owner" {
		return e.BadRequestError("Group owners cannot leave the group. Transfer ownership first.", nil)
	}

	// Remove membership
	if err := e.App.Delete(memberRecord); err != nil {
		return e.InternalServerError("Failed to leave group", err)
	}

	// Update member count in channel
	currentCount := groupChannel.GetInt("member_count")
	if currentCount > 0 {
		groupChannel.Set("member_count", currentCount-1)
		if err := e.App.Save(groupChannel); err != nil {
			log.Printf("Warning: Failed to update group member count: %v", err)
		}
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message": "Successfully left group",
	})
}

// GetGroupMembers returns the list of group members
// @Summary Get group members
// @Description Get all members of a group channel
// @Tags groups
// @Accept json
// @Produce json
// @Param groupId path string true "Group channel ID"
// @Success 200 {array} core.Record "List of group members"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/groups/{groupId}/members [get]
func GetGroupMembers(e *core.RequestEvent) error {
	// Verify authentication
	userRecord, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	groupId := e.Request.PathValue("groupId")
	if groupId == "" {
		return e.BadRequestError("Group ID is required", nil)
	}

	// Check if user is a member of the group
	memberRecords, err := e.App.FindRecordsByFilter(
		"channel_members",
		"channel = {:channelId} && user = {:userId}",
		"",
		1,
		0,
		map[string]interface{}{
			"channelId": groupId,
			"userId":    userRecord.Id,
		},
	)
	if err != nil || len(memberRecords) == 0 {
		return e.ForbiddenError("Not a member of this group", nil)
	}

	// Get all group members with user details
	allMembers, err := e.App.FindRecordsByFilter(
		"channel_members",
		"channel = {:channelId}",
		"sort_order ASC",
		0,
		0,
		map[string]interface{}{
			"channelId": groupId,
		},
	)
	if err != nil {
		return e.InternalServerError("Failed to get group members", err)
	}

	return e.JSON(http.StatusOK, allMembers)
}

// InviteToGroup invites a user to a group
// @Summary Invite user to group
// @Description Invite a user to join a group (group admin/owner only)
// @Tags groups
// @Accept json
// @Produce json
// @Param groupId path string true "Group channel ID"
// @Param body body object true "User details: { user_pubkey, site_host }"
// @Success 200 {object} map[string]interface{} "Invitation created"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/groups/{groupId}/invite [post]
func InviteToGroup(e *core.RequestEvent) error {
	// TODO: Implement invitation system
	return e.BadRequestError("Group invitations not implemented yet", nil)
}

// KickFromGroup removes a user from a group
// @Summary Kick user from group
// @Description Remove a user from a group (group admin/owner only)
// @Tags groups
// @Accept json
// @Produce json
// @Param groupId path string true "Group channel ID"
// @Param userId path string true "User ID to kick"
// @Success 200 {object} map[string]interface{} "User kicked"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/groups/{groupId}/members/{userId} [delete]
func KickFromGroup(e *core.RequestEvent) error {
	// TODO: Implement kick functionality
	return e.BadRequestError("Group kick functionality not implemented yet", nil)
}