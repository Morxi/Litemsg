package routes

import (
	"net/http"

	"github.com/morxi/NiteChat/internal/api/dto"
	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/notifications"
	"github.com/pocketbase/pocketbase/core"
)

func RegisterNotificationRoutes(se *core.ServeEvent, notifManager *notifications.Manager) {
	group := se.Router.Group("/api/push")

	// Get VAPID Public Key
	group.GET("/vapid-public-key", func(e *core.RequestEvent) error {
		return e.JSON(http.StatusOK, map[string]string{
			"publicKey": notifManager.GetPublicKey(),
		})
	})

	// Subscribe
	group.POST("/subscribe", func(e *core.RequestEvent) error {
		return Subscribe(e)
	})

	// Unsubscribe
	group.POST("/unsubscribe", func(e *core.RequestEvent) error {
		return Unsubscribe(e)
	})

	// Get Subscriptions
	group.POST("/subscriptions", func(e *core.RequestEvent) error {
		return GetSubscriptions(e)
	})
}

// GetSubscriptions returns the list of subscribed channels for an endpoint
// @Summary Get subscribed channels
// @Description Get the list of channel IDs the client is subscribed to
// @Tags notifications
// @Accept json
// @Produce json
// @Param body body object true "Endpoint details"
// @Success 200 {object} map[string][]string
// @Failure 400 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/push/subscriptions [post]
func GetSubscriptions(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	data := struct {
		Endpoint string `json:"endpoint"`
	}{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if data.Endpoint == "" {
		return e.BadRequestError("Endpoint is required", nil)
	}

	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	subRecord, err := e.App.FindFirstRecordByFilter("push_subscriptions", "endpoint = {:endpoint}", map[string]interface{}{
		"endpoint": data.Endpoint,
	})

	var channels []string
	if err != nil {
		channels = []string{}
	} else {
		owner := subRecord.GetString("user")
		if owner != "" && owner != authUser.Id {
			return e.JSON(http.StatusOK, map[string]interface{}{"channels": []string{}})
		}

		if owner == "" {
			subRecord.Set("user", authUser.Id)
			if saveErr := e.App.Save(subRecord); saveErr != nil {
				return e.InternalServerError("Failed to update subscription owner", saveErr)
			}
		}

		channels = subRecord.GetStringSlice("channels")
	}

	return e.JSON(http.StatusOK, map[string]interface{}{"channels": channels})
}

// Subscribe handles push subscription requests
// @Summary Subscribe to push notifications
// @Description Subscribe a client to push notifications for a specific channel
// @Tags notifications
// @Accept json
// @Produce json
// @Param body body dto.SubscriptionRequest true "Subscription details"
// @Success 200 {object} map[string]string
// @Failure 400 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/push/subscribe [post]
func Subscribe(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	data := dto.SubscriptionRequest{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if data.Endpoint == "" || data.Keys.P256dh == "" || data.Keys.Auth == "" || data.Channel == "" {
		return e.BadRequestError("Missing required fields", nil)
	}

	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	// Find channel by name or ID
	channelRecord, err := e.App.FindRecordById("channels", data.Channel)
	if err != nil {
		// Try by name
		records, err := e.App.FindRecordsByFilter("channels", "name = {:name}", "", 1, 0, map[string]interface{}{"name": data.Channel})
		if err != nil || len(records) == 0 {
			return e.NotFoundError("Channel not found", nil)
		}
		channelRecord = records[0]
	}

	// Check if subscription already exists for this endpoint
	subRecord, err := e.App.FindFirstRecordByFilter("push_subscriptions", "endpoint = {:endpoint}", map[string]interface{}{
		"endpoint": data.Endpoint,
	})

	var channels []string
	if err != nil {
		// Create new subscription
		collection, err := e.App.FindCollectionByNameOrId("push_subscriptions")
		if err != nil {
			return e.InternalServerError("Failed to find collection", err)
		}

		subRecord = core.NewRecord(collection)
		subRecord.Set("endpoint", data.Endpoint)
		channels = []string{}
	} else {
		channels = subRecord.GetStringSlice("channels")
		if owner := subRecord.GetString("user"); owner != "" && owner != authUser.Id {
			channels = []string{}
		}
	}

	// Append the requested channel if missing
	found := false
	for _, ch := range channels {
		if ch == channelRecord.Id {
			found = true
			break
		}
	}
	if !found {
		channels = append(channels, channelRecord.Id)
	}

	subRecord.Set("channels", channels)
	subRecord.Set("p256dh", data.Keys.P256dh)
	subRecord.Set("auth", data.Keys.Auth)
	subRecord.Set("user", authUser.Id)

	if err := e.App.Save(subRecord); err != nil {
		return e.InternalServerError("Failed to save subscription", err)
	}

	return e.JSON(http.StatusOK, map[string]string{"status": "subscribed"})
}

// Unsubscribe handles unsubscribe requests
// @Summary Unsubscribe from push notifications
// @Description Unsubscribe a client from push notifications
// @Tags notifications
// @Accept json
// @Produce json
// @Param body body dto.UnsubscribeRequest true "Unsubscribe details"
// @Success 200 {object} map[string]string
// @Failure 400 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/push/unsubscribe [post]
func Unsubscribe(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	data := dto.UnsubscribeRequest{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if data.Endpoint == "" {
		return e.BadRequestError("Endpoint is required", nil)
	}

	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	subRecord, err := e.App.FindFirstRecordByFilter("push_subscriptions", "endpoint = {:endpoint}", map[string]interface{}{
		"endpoint": data.Endpoint,
	})
	if err != nil {
		// Already unsubscribed or not found
		return e.JSON(http.StatusOK, map[string]string{"status": "unsubscribed"})
	}

	if owner := subRecord.GetString("user"); owner != "" && owner != authUser.Id {
		return e.ForbiddenError("Subscription belongs to another user", nil)
	}

	if owner := subRecord.GetString("user"); owner == "" {
		subRecord.Set("user", authUser.Id)
	}

	if data.Channel != "" {
		// Find channel ID
		channelId := data.Channel
		// Check if it's a name
		if _, err := e.App.FindRecordById("channels", data.Channel); err != nil {
			records, err := e.App.FindRecordsByFilter("channels", "name = {:name}", "", 1, 0, map[string]interface{}{"name": data.Channel})
			if err == nil && len(records) > 0 {
				channelId = records[0].Id
			}
		}

		// Remove specific channel
		channels := subRecord.GetStringSlice("channels")
		newChannels := []string{}
		for _, ch := range channels {
			if ch != channelId {
				newChannels = append(newChannels, ch)
			}
		}
		subRecord.Set("channels", newChannels)

		if len(newChannels) == 0 {
			// No more channels, delete subscription
			if err := e.App.Delete(subRecord); err != nil {
				return e.InternalServerError("Failed to delete subscription", err)
			}
		} else {
			if err := e.App.Save(subRecord); err != nil {
				return e.InternalServerError("Failed to update subscription", err)
			}
		}
	} else {
		// Unsubscribe from all
		if err := e.App.Delete(subRecord); err != nil {
			return e.InternalServerError("Failed to delete subscription", err)
		}
	}

	return e.JSON(http.StatusOK, map[string]string{"status": "unsubscribed"})
}
