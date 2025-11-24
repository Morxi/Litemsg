package routes

import (
	"fmt"
	"log"
	"net/http"
	"sort"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/pocketbase/pocketbase/core"
)

// shouldShowChannelInDiscovery determines if a channel should be shown in discovery section
// This is a heuristic to avoid showing channels that the user has explicitly left
func shouldShowChannelInDiscovery(channelId, userId string) bool {
	// For a production system, you would have a user_channel_history table to track
	// when users leave channels. For now, we'll use a simple heuristic.

	// For the current implementation, we'll not show channels in discovery if the user
	// has likely explicitly joined and left them. However, since we don't have a history table,
	// we'll use a different approach: check if this is a "default" or "system" channel
	// that should always be discoverable vs user-created channels

	// This is a simplified heuristic - in production you'd want proper membership tracking
	return true // For now, show all channels in discovery
}

// RegisterUserChannelRoutes registers user channel management routes
func RegisterUserChannelRoutes(se *core.ServeEvent) {
	// Get user's channels with custom sort order (includes both channels and conversations)
	se.Router.GET("/api/users/{pubkey}/channels", GetUserChannels)

	// Update user's channel sort order
	se.Router.PUT("/api/users/{pubkey}/channels/sort", UpdateChannelSortOrder)

	// Join a public channel
	se.Router.POST("/api/users/{pubkey}/channels/{channelId}/join", JoinChannel)

	// Leave/delete a channel (for DM channels, removes user from the channel)
	se.Router.DELETE("/api/users/{pubkey}/channels/{channelId}", LeaveChannel)

	// Debug endpoint to check existing memberships
	se.Router.GET("/api/users/{pubkey}/memberships/debug", DebugUserMemberships)
}

// DebugUserMemberships returns detailed information about user's channel memberships
// @Summary Debug user memberships
// @Description Get detailed information about user's channel memberships for debugging
// @Tags user channels
// @Accept json
// @Produce json
// @Param pubkey path string true "User public key"
// @Success 200 {object} object "Debug information about user memberships"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/users/{pubkey}/memberships/debug [get]
func DebugUserMemberships(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	pubkey := e.Request.PathValue("pubkey")
	if pubkey == "" {
		return e.BadRequestError("Public key is required", nil)
	}

	// Find the user
	user, err := e.App.FindFirstRecordByData("chat_users", "pubkey", pubkey)
	if err != nil {
		return e.NotFoundError("User not found", err)
	}

	// Get all channel memberships for this user
	memberships, err := e.App.FindRecordsByFilter(
		"channel_members",
		"user = {:user}",
		"-created",
		0, 0,
		map[string]interface{}{"user": user.Id},
	)
	if err != nil {
		return e.InternalServerError("Failed to fetch user memberships", err)
	}

	// Get all conversation memberships for this user
	conversationMemberships, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"user = {:user}",
		"-joined_at",
		0, 0,
		map[string]interface{}{"user": user.Id},
	)
	if err != nil {
		return e.InternalServerError("Failed to fetch conversation memberships", err)
	}

	type MembershipInfo struct {
		ID          string `json:"id"`
		ChannelID   string `json:"channel_id"`
		ChannelName string `json:"channel_name"`
		ChannelType string `json:"channel_type"`
		Role        string `json:"role"`
		SortOrder   int64  `json:"sort_order"`
		Created     string `json:"created"`
		Type        string `json:"type"` // "channel" or "conversation"
	}

	membershipInfo := make([]MembershipInfo, 0, len(memberships)+len(conversationMemberships))

	// Add channel memberships
	for _, membership := range memberships {
		channel, err := e.App.FindRecordById("channels", membership.GetString("channel"))
		if err != nil {
			continue // Skip if channel not found
		}

		membershipInfo = append(membershipInfo, MembershipInfo{
			ID:          membership.Id,
			ChannelID:   membership.GetString("channel"),
			ChannelName: channel.GetString("name"),
			ChannelType: channel.GetString("type"),
			Role:        membership.GetString("role"),
			SortOrder:   int64(membership.GetInt("sort_order")),
			Created:     membership.GetDateTime("created").String(),
			Type:        "channel",
		})
	}

	// Add conversation memberships
	for _, membership := range conversationMemberships {
		conversation, err := e.App.FindRecordById("private_conversations", membership.GetString("conversation"))
		if err != nil {
			continue // Skip if conversation not found
		}

		channelName := conversation.GetString("name")
		if conversation.GetString("type") == "private_message" {
			// For private_message, get other user's name
			otherMembership, _ := e.App.FindRecordsByFilter(
				"private_conversation_members",
				"conversation = {:conversation} && user != {:user}",
				"",
				1, 0,
				map[string]interface{}{
					"conversation": conversation.Id,
					"user":         user.Id,
				},
			)
			if len(otherMembership) > 0 {
				otherUser, _ := e.App.FindRecordById("chat_users", otherMembership[0].GetString("user"))
				if otherUser != nil {
					channelName = otherUser.GetString("nickname")
				}
			}
		}

		membershipInfo = append(membershipInfo, MembershipInfo{
			ID:          membership.Id,
			ChannelID:   membership.GetString("conversation"),
			ChannelName: channelName,
			ChannelType: conversation.GetString("type"),
			Role:        membership.GetString("role"),
			SortOrder:   int64(membership.GetInt("sort_order")),
			Created:     membership.GetDateTime("joined_at").String(),
			Type:        "conversation",
		})
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"user_id":     user.Id,
		"user_pubkey": pubkey,
		"memberships": membershipInfo,
		"total_count": len(membershipInfo),
	})
}

// ChannelInfo represents complete channel information for a user
type ChannelInfo struct {
	ID                   string                 `json:"id"`
	Name                 string                 `json:"name"`
	Description          string                 `json:"description"`
	Type                 string                 `json:"type"`
	IsPrivate            bool                   `json:"is_private"`
	PersistMessages      bool                   `json:"persist_messages"`
	MessageCount         int                    `json:"message_count"`
	AllowGuestMessages   bool                   `json:"allow_guest_messages"`
	AllowGuestUploads    bool                   `json:"allow_guest_uploads"`
	MaxMembers           int                    `json:"max_members"`
	SortOrder            int64                  `json:"sort_order"`
	Role                 string                 `json:"role"`
	MemberID             string                 `json:"member_id"`
	Created              string                 `json:"created"`
	Updated              string                 `json:"updated"`
	TargetUser           *map[string]interface{} `json:"target_user,omitempty"` // For DM channels
}

// GetUserChannels returns the complete list of channels and conversations accessible to a user
// @Summary Get user channels and conversations
// @Description Get the complete list of public channels and private conversations accessible to a user
// @Tags user channels
// @Accept json
// @Produce json
// @Param pubkey path string true "User public key"
// @Success 200 {object} object "Complete channel and conversation information for the user"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/users/{pubkey}/channels [get]
func GetUserChannels(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	pubkey := e.Request.PathValue("pubkey")
	if pubkey == "" {
		return e.BadRequestError("Public key is required", nil)
	}

	// Find the user
	user, err := e.App.FindFirstRecordByData("chat_users", "pubkey", pubkey)
	if err != nil {
		return e.NotFoundError("User not found", err)
	}

	var allChannels []ChannelInfo

	// Get user's public channel memberships
	channelMemberships, err := e.App.FindRecordsByFilter(
		"channel_members",
		"user = {:user}",
		"", // We'll sort manually after fetching
		0, 0,
		map[string]interface{}{"user": user.Id},
	)
	if err == nil {
		for _, membership := range channelMemberships {
			channelId := membership.GetString("channel")
			channel, err := e.App.FindRecordById("channels", channelId)
			if err != nil || !channel.GetBool("active") {
				continue // Skip if channel not found or inactive
			}

			sortOrder := int64(membership.GetInt("sort_order"))
			if sortOrder == 0 {
				// Use created timestamp as default sort for unsorted channels
				sortOrder = membership.GetDateTime("created").Unix()
			}

			channelInfo := ChannelInfo{
				ID:                   channel.Id,
				Name:                 channel.GetString("name"),
				Description:          channel.GetString("description"),
				Type:                 channel.GetString("type"),
				IsPrivate:            channel.GetBool("is_private"),
				PersistMessages:      channel.GetBool("persist_messages"),
				MessageCount:         channel.GetInt("message_count"),
				AllowGuestMessages:   channel.GetBool("allow_guest_messages"),
				AllowGuestUploads:    channel.GetBool("allow_guest_uploads"),
				MaxMembers:           channel.GetInt("max_members"),
				SortOrder:            sortOrder,
				Role:                 membership.GetString("role"),
				MemberID:             membership.Id,
				Created:              channel.GetDateTime("created").String(),
				Updated:              channel.GetDateTime("updated").String(),
			}

			allChannels = append(allChannels, channelInfo)
		}
	}

	// Get user's private conversations (DMs and groups)
	conversationMemberships, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"user = {:user}",
		"-updated",
		0, 0,
		map[string]interface{}{"user": user.Id},
	)
	if err == nil {
		for _, membership := range conversationMemberships {
			conversationID := membership.GetString("conversation")
			conversation, err := e.App.FindRecordById("private_conversations", conversationID)
			if err != nil || !conversation.GetBool("active") {
				continue // Skip if conversation not found or inactive
			}

			sortOrder := int64(membership.GetInt("sort_order"))
			if sortOrder == 0 {
				// Use created timestamp as default sort for unsorted conversations
				sortOrder = membership.GetDateTime("joined_at").Unix()
			}

			channelInfo := ChannelInfo{
				ID:                   conversation.Id,
				Name:                 conversation.GetString("name"),
				Description:          conversation.GetString("description"),
				Type:                 "conversation", // Mark as conversation type
				IsPrivate:            true, // All conversations are private
				PersistMessages:      true, // Conversations always persist messages
				MessageCount:         0,    // TODO: Get actual message count
				AllowGuestMessages:   false,
				AllowGuestUploads:    false,
				MaxMembers:           conversation.GetInt("max_members"),
				SortOrder:            sortOrder,
				Role:                 membership.GetString("role"),
				MemberID:             membership.Id,
				Created:              conversation.GetDateTime("created").String(),
				Updated:              conversation.GetDateTime("updated").String(),
			}

			// For private_message conversations, show the other user's info
			if conversation.GetString("type") == "private_message" {
				// Get the other user in the private message
				conversationMemberships, _ := e.App.FindRecordsByFilter(
					"private_conversation_members",
					"conversation = {:conversation} && user != {:user}",
					"",
					1, 0,
					map[string]interface{}{
						"conversation": conversation.Id,
						"user":         user.Id,
					},
				)

				if len(conversationMemberships) > 0 {
					otherUserID := conversationMemberships[0].GetString("user")
					otherUser, _ := e.App.FindRecordById("chat_users", otherUserID)
					if otherUser != nil {
						channelInfo.Name = otherUser.GetString("nickname") // Display as other user's nickname
						channelInfo.TargetUser = &map[string]interface{}{
							"id":       otherUser.Id,
							"nickname": otherUser.GetString("nickname"),
							"avatar":   otherUser.GetString("avatar"),
						}
					}
				}
			}

			allChannels = append(allChannels, channelInfo)
		}
	}

	// Sort all channels by sort_order
	sort.Slice(allChannels, func(i, j int) bool {
		return allChannels[i].SortOrder < allChannels[j].SortOrder
	})

	
	// Re-sort after adding public channels
	sort.Slice(allChannels, func(i, j int) bool {
		return allChannels[i].SortOrder < allChannels[j].SortOrder
	})

	return e.JSON(http.StatusOK, map[string]interface{}{
		"channels":      allChannels,
		"total":         len(allChannels),
		"user_id":       user.Id,
		"user_pubkey":   pubkey,
		"user_nickname": user.GetString("nickname"),
	})
}

// UpdateChannelSortOrder updates the sort order of channels for a user
// @Summary Update channel sort order
// @Description Update the sort order of channels for a user (drag and drop)
// @Tags user channels
// @Accept json
// @Produce json
// @Param pubkey path string true "User public key"
// @Param order body dto.UpdateChannelSortOrderRequest true "Array of channel objects with id and sort_order"
// @Success 200 {object} map[string]string "Success message"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/users/{pubkey}/channels/sort [put]
func UpdateChannelSortOrder(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	pubkey := e.Request.PathValue("pubkey")
	if pubkey == "" {
		return e.BadRequestError("Public key is required", nil)
	}

	// Find the user
	user, err := e.App.FindFirstRecordByData("chat_users", "pubkey", pubkey)
	if err != nil {
		return e.NotFoundError("User not found", err)
	}

	// Parse request body
	var req struct {
		Channels []struct {
			ID        string `json:"id"`
			SortOrder int64  `json:"sort_order"`
		} `json:"channels"`
	}

	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if len(req.Channels) == 0 {
		return e.BadRequestError("Channels array is required", nil)
	}

	// Verify user owns all channels in the request
	for _, channel := range req.Channels {
		// Check if it's a channel or conversation
		channelRecord, err := e.App.FindRecordById("channels", channel.ID)
		isConversation := false
		if err != nil {
			// Try conversation instead
			channelRecord, err = e.App.FindRecordById("private_conversations", channel.ID)
			if err != nil {
				return e.NotFoundError("Channel/Conversation not found: "+channel.ID, nil)
			}
			isConversation = true
		}

		if !isConversation {
			// Handle channel sort order
			channelType := channelRecord.GetString("type")
			if channelType != "public" {
				// For non-public channels, verify membership
				memberships, err := e.App.FindRecordsByFilter(
					"channel_members",
					"channel = {:channel} && user = {:user}",
					"",
					1, 0,
					map[string]interface{}{
						"channel": channel.ID,
						"user":    user.Id,
					},
				)
				if err != nil || len(memberships) == 0 {
					return e.BadRequestError("User is not a member of channel "+channel.ID, nil)
				}
				membership := memberships[0]

				// Update sort order for existing membership
				membership.Set("sort_order", channel.SortOrder)
				if err := e.App.Save(membership); err != nil {
					return e.InternalServerError("Failed to update sort order for channel "+channel.ID, err)
				}
			} else {
				// For public channels, create membership if it doesn't exist, then update sort order
				log.Printf("Processing sort order for public channel %s (user: %s, order: %d)", channel.ID, user.Id, channel.SortOrder)

				// Try multiple approaches to find existing membership
				var existingMembership *core.Record
				var membershipFound bool

				// Approach 1: Try FindRecordsByFilter with proper PocketBase syntax
				memberships, err := e.App.FindRecordsByFilter(
					"channel_members",
					"channel = {:channel} && user = {:user}",
					"",
					1, 0,
					map[string]interface{}{
						"channel": channel.ID,
						"user":    user.Id,
					},
				)
				if err == nil && len(memberships) > 0 {
					log.Printf("Found existing membership using FindRecordsByFilter for channel %s", channel.ID)
					existingMembership = memberships[0]
					membershipFound = true
				} else {
					log.Printf("FindRecordsByFilter failed for channel %s: %v", channel.ID, err)
				}

				if membershipFound {
					// Update existing membership sort order
					log.Printf("Updating sort order for existing membership: channel=%s, user=%s, old_order=%d, new_order=%d",
						channel.ID, user.Id, existingMembership.GetInt("sort_order"), channel.SortOrder)
					existingMembership.Set("sort_order", channel.SortOrder)
					if err := e.App.Save(existingMembership); err != nil {
						return e.InternalServerError("Failed to update sort order for existing membership of public channel "+channel.ID, err)
					}
					log.Printf("Successfully updated sort order for channel %s", channel.ID)
				} else {
					// Create new membership for public channel
					log.Printf("Creating new membership for public channel %s, user %s", channel.ID, user.Id)

					memberCollection, err := e.App.FindCollectionByNameOrId("channel_members")
					if err != nil {
						return e.InternalServerError("Failed to find channel_members collection: "+err.Error(), err)
					}

					log.Printf("Found channel_members collection: %s", memberCollection.Name)

					newMembership := core.NewRecord(memberCollection)
					newMembership.Set("channel", channel.ID)
					newMembership.Set("user", user.Id)
					newMembership.Set("role", "member")
					newMembership.Set("sort_order", channel.SortOrder)

					log.Printf("Attempting to save new membership record for channel %s", channel.ID)
					if err := e.App.Save(newMembership); err != nil {
						log.Printf("Failed to save new membership for channel %s: %v", channel.ID, err)

						// Provide more detailed error information
						errorMsg := fmt.Sprintf("Failed to create membership for public channel %s. User: %s, Error: %v",
							channel.ID, user.Id, err)
						return e.InternalServerError(errorMsg, err)
					}
					log.Printf("Successfully created new membership for channel %s", channel.ID)
				}
			}
		} else {
			// Handle conversation sort order
			// Verify membership
			memberships, err := e.App.FindRecordsByFilter(
				"private_conversation_members",
				"conversation = {:conversation} && user = {:user}",
				"",
				1, 0,
				map[string]interface{}{
					"conversation": channel.ID,
					"user":         user.Id,
				},
			)
			if err != nil || len(memberships) == 0 {
				return e.BadRequestError("User is not a member of conversation "+channel.ID, nil)
			}
			membership := memberships[0]

			// Update sort order for existing membership
			membership.Set("sort_order", channel.SortOrder)
			if err := e.App.Save(membership); err != nil {
				return e.InternalServerError("Failed to update sort order for conversation "+channel.ID, err)
			}
		}
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message":    "Channel sort order updated successfully",
		"updated":    len(req.Channels),
		"user_pubkey": pubkey,
	})
}

// LeaveChannel allows a user to leave a channel
// @Summary Leave channel
// @Description Remove a user from a channel. Works for all channel types including public channels, private channels, and conversations.
// @Tags user channels
// @Accept json
// @Produce json
// @Param pubkey path string true "User public key"
// @Param channelId path string true "Channel ID"
// @Success 200 {object} map[string]string "Success message"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/users/{pubkey}/channels/{channelId} [delete]
func LeaveChannel(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	pubkey := e.Request.PathValue("pubkey")
	channelId := e.Request.PathValue("channelId")

	if pubkey == "" {
		return e.BadRequestError("Public key is required", nil)
	}
	if channelId == "" {
		return e.BadRequestError("Channel ID is required", nil)
	}

	// Find the user
	user, err := e.App.FindFirstRecordByData("chat_users", "pubkey", pubkey)
	if err != nil {
		return e.NotFoundError("User not found", err)
	}

	// Try to find as a channel first
	channel, err := e.App.FindRecordById("channels", channelId)
	if err != nil {
		// Try to find as a conversation
		conversation, err := e.App.FindRecordById("private_conversations", channelId)
		if err != nil {
			return e.NotFoundError("Channel/Conversation not found", err)
		}

		// Handle leaving a conversation
		return leaveConversation(e, user, conversation)
	}

	// Handle leaving a channel
	return leavePublicChannel(e, user, channel)
}

func leaveConversation(e *core.RequestEvent, user *core.Record, conversation *core.Record) error {
	// Find the user's membership in the conversation
	memberships, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"conversation = {:conversation} && user = {:user}",
		"",
		1, 0,
		map[string]interface{}{
			"conversation": conversation.Id,
			"user":         user.Id,
		},
	)
	if err != nil {
		return e.InternalServerError("Failed to check conversation membership", err)
	}

	// If user is not a member, consider it already left - this is an idempotent operation
	if len(memberships) == 0 {
		log.Printf("[API] User %s attempted to leave conversation %s but was not a member (treating as success)",
			user.GetString("nickname"), conversation.GetString("name"))

		return e.JSON(http.StatusOK, map[string]interface{}{
			"message":        "Successfully left conversation (already not a member)",
			"conversation_id": conversation.Id,
			"user_pubkey":     user.GetString("pubkey"),
			"status":          "already_left",
		})
	}

	// Remove the user from the conversation
	membership := memberships[0]
	if err := e.App.Delete(membership); err != nil {
		return e.InternalServerError("Failed to remove user from conversation", err)
	}

	// Update member count
	currentCount := conversation.GetInt("member_count")
	if currentCount > 0 {
		conversation.Set("member_count", currentCount-1)
		e.App.Save(conversation)
	}

	// Log the action
	log.Printf("[API] User %s left conversation %s", user.GetString("nickname"), conversation.GetString("name"))

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message":        "Successfully left conversation",
		"conversation_id": conversation.Id,
		"user_pubkey":     user.GetString("pubkey"),
		"status":          "left",
	})
}

func leavePublicChannel(e *core.RequestEvent, user *core.Record, channel *core.Record) error {
	// Find the user's membership in the channel
	memberships, err := e.App.FindRecordsByFilter(
		"channel_members",
		"channel = {:channel} && user = {:user}",
		"",
		1, 0,
		map[string]interface{}{
			"channel": channel.Id,
			"user":    user.Id,
		},
	)
	if err != nil {
		return e.InternalServerError("Failed to check channel membership", err)
	}

	// If user is not a member, consider it already left - this is an idempotent operation
	if len(memberships) == 0 {
		channelType := channel.GetString("type")
		log.Printf("[API] User %s attempted to leave %s channel %s but was not a member (treating as success)",
			user.GetString("nickname"), channelType, channel.GetString("name"))

		return e.JSON(http.StatusOK, map[string]interface{}{
			"message":      "Successfully left channel (already not a member)",
			"channel_id":   channel.Id,
			"user_pubkey":  user.GetString("pubkey"),
			"channel_name": channel.GetString("name"),
			"status":       "already_left",
		})
	}

	// Remove the user from the channel
	membership := memberships[0]
	if err := e.App.Delete(membership); err != nil {
		return e.InternalServerError("Failed to remove user from channel", err)
	}

	// Log the action
	channelType := channel.GetString("type")
	log.Printf("[API] User %s left %s channel %s", user.GetString("nickname"), channelType, channel.GetString("name"))

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message":      "Successfully left channel",
		"channel_id":   channel.Id,
		"user_pubkey":  user.GetString("pubkey"),
		"channel_name": channel.GetString("name"),
		"status":       "left",
	})
}

// JoinChannel allows a user to join a public channel
// @Summary Join channel
// @Description Add a user to a public channel. Works for public channels only.
// @Tags user channels
// @Accept json
// @Produce json
// @Param pubkey path string true "User public key"
// @Param channelId path string true "Channel ID"
// @Success 200 {object} map[string]interface{} "Success message with membership details"
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 409 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/users/{pubkey}/channels/{channelId}/join [post]
func JoinChannel(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	pubkey := e.Request.PathValue("pubkey")
	channelId := e.Request.PathValue("channelId")

	if pubkey == "" {
		return e.BadRequestError("Public key is required", nil)
	}
	if channelId == "" {
		return e.BadRequestError("Channel ID is required", nil)
	}

	// Find the user
	user, err := e.App.FindFirstRecordByData("chat_users", "pubkey", pubkey)
	if err != nil {
		return e.NotFoundError("User not found", err)
	}

	// Find the channel
	channel, err := e.App.FindRecordById("channels", channelId)
	if err != nil {
		return e.NotFoundError("Channel not found", err)
	}

	// Check if channel is joinable
	channelType := channel.GetString("type")
	if channelType == "group" {
		return e.BadRequestError("Use /api/groups/"+channelId+"/join to join group channels", nil)
	}

	// Only allow joining public channels
	if channel.GetBool("is_private") {
		return e.ForbiddenError("Cannot join private channel", nil)
	}

	// Check if user is already a member
	existingMemberships, err := e.App.FindRecordsByFilter(
		"channel_members",
		"channel = {:channel} && user = {:user}",
		"",
		1, 0,
		map[string]interface{}{
			"channel": channel.Id,
			"user":    user.Id,
		},
	)
	if err != nil {
		return e.InternalServerError("Failed to check existing membership", err)
	}

	if len(existingMemberships) > 0 {
		// User is already a member - return success (idempotent)
		return e.JSON(http.StatusOK, map[string]interface{}{
			"message":      "Already a member of channel",
			"channel_id":   channel.Id,
			"user_pubkey":  user.GetString("pubkey"),
			"channel_name": channel.GetString("name"),
			"role":         existingMemberships[0].GetString("role"),
			"status":       "already_member",
		})
	}

	// Create new membership
	memberCollection, err := e.App.FindCollectionByNameOrId("channel_members")
	if err != nil {
		return e.InternalServerError("Failed to find channel_members collection", err)
	}

	newMembership := core.NewRecord(memberCollection)
	newMembership.Set("channel", channel.Id)
	newMembership.Set("user", user.Id)
	newMembership.Set("role", "member")
	newMembership.Set("sort_order", 999) // Put new members at the bottom

	if err := e.App.Save(newMembership); err != nil {
		return e.InternalServerError("Failed to join channel", err)
	}

	// Update channel member count if the field exists
	currentCount := channel.GetInt("member_count")
	if currentCount >= 0 {
		channel.Set("member_count", currentCount+1)
		// Ensure required fields have valid values before saving
		if channel.GetString("allowed_senders") == "" {
			channel.Set("allowed_senders", "all") // Default to "all" for public channels
		}
		if err := e.App.Save(channel); err != nil {
			log.Printf("Warning: Failed to update channel member count: %v", err)
		}
	}

	// Log the action
	log.Printf("[API] User %s joined %s channel %s", user.GetString("nickname"), channelType, channel.GetString("name"))

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message":      "Successfully joined channel",
		"channel_id":   channel.Id,
		"user_pubkey":  user.GetString("pubkey"),
		"channel_name": channel.GetString("name"),
		"role":         "member",
		"status":       "joined",
	})
}