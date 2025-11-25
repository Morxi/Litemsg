package routes

import (
	"encoding/json"
	"log"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

// RegisterNATSKVRoutes registers NATS KV related routes
func RegisterNATSKVRoutes(se *core.ServeEvent, natsManager *nats.Manager) {
	if natsManager == nil {
		se.App.Logger().Warn("NATS manager is nil, skipping KV routes registration")
		return
	}

	manager := natsManager

	// Middleware to check NATS connection and authenticate
	requireAuthAndNATS := func(handler func(e *core.RequestEvent) error) func(e *core.RequestEvent) error {
		return func(e *core.RequestEvent) error {
			// Check NATS connection
			if !manager.IsConnected() {
				return e.JSON(503, map[string]string{"error": "NATS not connected"})
			}

			// Verify signature
			if err := auth.VerifySignature(e.App)(e); err != nil {
				return e.JSON(401, map[string]string{"error": "Authentication required"})
			}

			return handler(e)
		}
	}

	// Session KV routes
	se.Router.GET("/api/nats-kv/sessions", requireAuthAndNATS(func(e *core.RequestEvent) error {
		kvManager := manager.GetKVManager()
		if kvManager == nil {
			return e.JSON(503, map[string]string{"error": "KV manager not available"})
		}

		// Get user pubkey from headers
		pubkey := e.Request.Header.Get("X-Pubkey")
		if pubkey == "" {
			return e.JSON(401, map[string]string{"error": "Pubkey required"})
		}

		sessions, err := kvManager.GetSessionsByUser(pubkey)
		if err != nil {
			return e.JSON(500, map[string]string{"error": "Failed to get sessions"})
		}

		return e.JSON(200, map[string]interface{}{
			"sessions": sessions,
			"count":    len(sessions),
		})
	}))

	// Temporary channel routes
	se.Router.GET("/api/nats-kv/temp-channels", requireAuthAndNATS(func(e *core.RequestEvent) error {
		tempChannelManager := manager.GetTempChannelManager()
		if tempChannelManager == nil {
			return e.JSON(503, map[string]string{"error": "Temp channel manager not available"})
		}

		// Get user pubkey from headers
		pubkey := e.Request.Header.Get("X-Pubkey")
		if pubkey == "" {
			return e.JSON(401, map[string]string{"error": "Pubkey required"})
		}

		channels, err := tempChannelManager.GetTempChannelsByUser(pubkey)
		if err != nil {
			return e.JSON(500, map[string]string{"error": "Failed to get temp channels"})
		}

		return e.JSON(200, map[string]interface{}{
			"channels": channels,
			"count":    len(channels),
		})
	}))

	// Create temporary channel
	se.Router.POST("/api/nats-kv/temp-channels", requireAuthAndNATS(func(e *core.RequestEvent) error {
		tempChannelManager := manager.GetTempChannelManager()
		if tempChannelManager == nil {
			return e.JSON(503, map[string]string{"error": "Temp channel manager not available"})
		}

		// Get user pubkey from headers
		pubkey := e.Request.Header.Get("X-Pubkey")
		if pubkey == "" {
			return e.JSON(401, map[string]string{"error": "Pubkey required"})
		}

		// Parse request body
		var req struct {
			Name        string `json:"name"`
			Description string `json:"description,omitempty"`
		}

		if err := json.NewDecoder(e.Request.Body).Decode(&req); err != nil {
			return e.JSON(400, map[string]string{"error": "Invalid request body"})
		}

		if req.Name == "" {
			return e.JSON(400, map[string]string{"error": "Channel name is required"})
		}

		// Create channel with default config
		config := nats.TempChannelConfig{}
		channel, err := tempChannelManager.CreateTempChannel(pubkey, req.Name, req.Description, config)
		if err != nil {
			return e.JSON(500, map[string]string{"error": err.Error()})
		}

		return e.JSON(201, channel)
	}))

	// KV status route
	se.Router.GET("/api/nats-kv/status", func(e *core.RequestEvent) error {
		kvManager := manager.GetKVManager()
		tempChannelManager := manager.GetTempChannelManager()

		status := map[string]interface{}{
			"nats_connected": manager.IsConnected(),
			"kv_manager_available": kvManager != nil,
			"temp_channel_manager_available": tempChannelManager != nil,
		}

		if kvManager != nil {
			kvStatus, err := kvManager.GetStoreStatus()
			if err != nil {
				status["kv_stores"] = map[string]string{"error": err.Error()}
			} else {
				status["kv_stores"] = kvStatus
			}
		}

		return e.JSON(200, status)
	})

	// Cleanup routes
	se.Router.POST("/api/nats-kv/cleanup", requireAuthAndNATS(func(e *core.RequestEvent) error {
		kvManager := manager.GetKVManager()
		if kvManager == nil {
			return e.JSON(503, map[string]string{"error": "KV manager not available"})
		}

		// Clean up expired sessions
		if err := kvManager.CleanupExpiredSessions(); err != nil {
			return e.JSON(500, map[string]string{"error": "Failed to cleanup sessions"})
		}

		// Clean up expired channels
		if err := kvManager.CleanupExpiredChannels(); err != nil {
			return e.JSON(500, map[string]string{"error": "Failed to cleanup channels"})
		}

		return e.JSON(200, map[string]string{"message": "Cleanup completed successfully"})
	}))

	log.Println("[NATSKV] Registered NATS KV routes")
}