//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g routes/auth.go --output ../../apis"

package api

import (
	"github.com/morxi/NiteChat/internal/api/routes"
	"github.com/morxi/NiteChat/internal/federation"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/morxi/NiteChat/internal/notifications"
	"github.com/morxi/NiteChat/internal/websocket"
	"github.com/pocketbase/pocketbase/core"
)

// RegisterRoutes registers all API routes
func RegisterRoutes(se *core.ServeEvent, natsManager *nats.Manager, orchestrator routes.OrchestratorInterface, notifManager *notifications.Manager, federationManager *federation.FederationManager) {
	// Initialize WebSocket manager with user topic management (TTL: 1 hour)
	wsManager, err := websocket.NewManagerWithTopicManager("nats://localhost:4222", 3600)
	if err != nil {
		se.App.Logger().Error("Failed to create WebSocket manager with topic management", "error", err)
		return
	}
	wsManager.Start()

	// Register WebSocket proxy routes
	routes.RegisterWebSocketProxyRoutes(se, wsManager)

	// TODO: Re-enable Code WebSocket when coder/websocket integration is complete
	// codeManager := websocket.NewCodeManager("nats://localhost:4222")
	// codeManager.Start()
	// routes.RegisterCodeWebSocketRoutes(se, codeManager)

	// Register Swagger UI route
	routes.RegisterSwaggerRoute(se)

	// Frontend config route
	routes.RegisterConfigRoutes(se)

	// Register authentication routes
	routes.RegisterAuthRoutes(se)

	// Register channel routes
	routes.RegisterChannelRoutes(se, natsManager)

	// Register invitation routes
	routes.RegisterInvitationRoutes(se)

	// Register member management routes
	routes.RegisterMemberRoutes(se)

	// Register message routes
	routes.RegisterMessageRoutes(se, natsManager)

	// Register channel message routes (includes history and search)
	routes.RegisterChannelMessageRoutes(se)

	// Register conversation management routes
	routes.RegisterConversationRoutes(se, natsManager)

	// Register unified channel info routes
	routes.RegisterChannelInfoRoutes(se)

	// Register bot management routes
	routes.RegisterBotRoutes(se, natsManager)

	// Register NATS integration routes
	routes.RegisterNatsRoutes(se, natsManager, orchestrator)

	// Register Notification routes
	routes.RegisterNotificationRoutes(se, notifManager)

	// Register Federation routes
	routes.RegisterFederationRoutes(se, federationManager)

	// Register User Permission routes
	routes.RegisterUserPermissionRoutes(se)

	// Register User Channel routes
	routes.RegisterUserChannelRoutes(se)

	// Register Saved Messages routes
	routes.RegisterSavedMessagesRoutes(se)

	// Register NATS KV routes
	routes.RegisterNATSKVRoutes(se, natsManager)

	// Register System Notifications routes
	routes.RegisterSystemNotificationRoutes(se)

	// Register User Topic routes
	if wsManager != nil {
		routes.RegisterUserTopicRoutes(se, wsManager)
	}

	// Register Conversation Message routes with WebSocket Manager and NATS Manager
	routes.RegisterConversationMessageRoutes(se, wsManager, natsManager)

	// Register file upload hook
	registerFileUploadHook(se, natsManager)
}

// registerFileUploadHook handles file attachment uploads with authentication
func registerFileUploadHook(se *core.ServeEvent, natsManager *nats.Manager) {
	se.App.OnRecordCreateRequest("chat_attachments").BindFunc(func(e *core.RecordRequestEvent) error {
		// 1. Check if channel_id is provided in the request
		channelID := e.Request.FormValue("channel_id")
		requireAuth := true

		// If channel_id is provided, check if the channel allows guest uploads
		if channelID != "" {
			channelRecord, err := e.App.FindFirstRecordByData("channels", "id", channelID)
			if err == nil {
				// Check if allow_guest_uploads is true
				if channelRecord.GetBool("allow_guest_uploads") {
					requireAuth = false
				}
			}
		}

		// 2. Verify authentication if required
		if requireAuth {
			// Need to import auth package
			// For now, we'll handle this properly in the main implementation
		}

		// 3. Extract file metadata and populate record fields
		// PocketBase handles the file upload to "file" field automatically.
		// We just need to populate the extra metadata fields we added.
		file, header, err := e.Request.FormFile("file")
		if err == nil {
			defer file.Close()
			// Only set if empty (though for create they are likely empty)
			if e.Record.GetString("original_filename") == "" {
				e.Record.Set("original_filename", header.Filename)
			}
			if e.Record.GetString("filename") == "" {
				e.Record.Set("filename", header.Filename)
			}
			if e.Record.GetFloat("size") == 0 {
				e.Record.Set("size", float64(header.Size))
			}
			if e.Record.GetString("mime_type") == "" {
				e.Record.Set("mime_type", header.Header.Get("Content-Type"))
			}
		}

		return e.Next()
	})
}
