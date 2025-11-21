package routes

import (
	"log"
	"net/http"
	"sort"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/pocketbase/pocketbase/core"
)

// RegisterUserChannelRoutes registers user channel management routes
func RegisterUserChannelRoutes(se *core.ServeEvent) {
	// Get user's channels with custom sort order
	se.Router.GET("/api/users/{pubkey}/channels", GetUserChannels)

	// Update user's channel sort order
	se.Router.PUT("/api/users/{pubkey}/channels/sort", UpdateChannelSortOrder)
}

// GetUserChannels returns the list of channels a user has joined, sorted by their custom order
// @Summary Get user channels
// @Description Get the list of channels a user has joined, sorted by their custom sort order
// @Tags user channels
// @Accept json
// @Produce json
// @Param pubkey path string true "User public key"
// @Success 200 {array} object "Array of channel objects with sort_order"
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
		return e.NotFoundError("User not found", nil)
	}

	// Get user's channel memberships
	memberships, err := e.App.FindRecordsByFilter(
		"channel_members",
		"user = {:user}",
		"", // We'll sort manually after fetching
		0, 0,
		map[string]interface{}{"user": user.Id},
	)
	if err != nil {
		return e.InternalServerError("Failed to fetch user channels", err)
	}

	// Prepare response with channel details and sort order
	type ChannelInfo struct {
		ID         string `json:"id"`
		Name       string `json:"name"`
		Desc       string `json:"description"`
		SortOrder  int64  `json:"sort_order"`
		Role       string `json:"role"`
		MemberID   string `json:"member_id"`
		Created    string `json:"created"`
	}

	channels := make([]ChannelInfo, 0, len(memberships))
	var hasUnsortedChannels bool

	for _, membership := range memberships {
		channelId := membership.GetString("channel")
		channel, err := e.App.FindRecordById("channels", channelId)
		if err != nil {
			continue // Skip if channel not found
		}

		sortOrder := int64(membership.GetInt("sort_order"))
		if sortOrder == 0 {
			hasUnsortedChannels = true
			// Use created timestamp as default sort for unsorted channels
			sortOrder = membership.GetDateTime("created").Unix()
		}

		channels = append(channels, ChannelInfo{
			ID:        channel.Id,
			Name:      channel.GetString("name"),
			Desc:      channel.GetString("description"),
			SortOrder: sortOrder,
			Role:      membership.GetString("role"),
			MemberID:  membership.Id,
			Created:   membership.GetDateTime("created").String(),
		})
	}

	// Sort channels by sort_order
	sort.Slice(channels, func(i, j int) bool {
		return channels[i].SortOrder < channels[j].SortOrder
	})

	// If there are unsorted channels, update them with proper sort order
	if hasUnsortedChannels {
		for i, channel := range channels {
			// Find and update the membership record
			membership, err := e.App.FindRecordById("channel_members", channel.MemberID)
			if err == nil {
				if membership.GetInt("sort_order") == 0 {
					membership.Set("sort_order", int64(i+1))
					if err := e.App.Save(membership); err != nil {
						log.Printf("Failed to update sort_order for channel %s: %v", channel.ID, err)
					}
				}
			}
		}
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"channels": channels,
		"total":    len(channels),
	})
}

// UpdateChannelSortOrder updates the sort order of channels for a user
// @Summary Update channel sort order
// @Description Update the sort order of channels for a user (drag and drop)
// @Tags user channels
// @Accept json
// @Produce json
// @Param pubkey path string true "User public key"
// @Param order body array[object] true "Array of channel objects with id and sort_order"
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
		return e.NotFoundError("User not found", nil)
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
		membership, err := e.App.FindFirstRecordByData(
			"channel_members",
			"channel && user",
			channel.ID+"&&"+user.Id,
		)
		if err != nil {
			return e.BadRequestError("User is not a member of channel "+channel.ID, nil)
		}

		// Update sort order
		membership.Set("sort_order", channel.SortOrder)
		if err := e.App.Save(membership); err != nil {
			return e.InternalServerError("Failed to update sort order for channel "+channel.ID, err)
		}
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message":    "Channel sort order updated successfully",
		"updated":    len(req.Channels),
		"user_pubkey": pubkey,
	})
}