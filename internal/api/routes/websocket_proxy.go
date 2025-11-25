package routes

import (
	"log"
	"net/http"
	"time"

	"github.com/morxi/NiteChat/internal/websocket"
	"github.com/pocketbase/pocketbase/core"
)

// RegisterWebSocketProxyRoutes registers the WebSocket proxy routes
func RegisterWebSocketProxyRoutes(se *core.ServeEvent, wsManager *websocket.Manager) {
	// WebSocket proxy endpoint
	se.Router.GET("/api/ws/proxy", func(e *core.RequestEvent) error {
		// Set CORS headers for WebSocket
		e.Response.Header().Set("Access-Control-Allow-Origin", "*")
		e.Response.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		e.Response.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")

		// Handle preflight requests
		if e.Request.Method == "OPTIONS" {
			return e.NoContent(http.StatusNoContent)
		}

		// Upgrade to WebSocket connection
		wsManager.HandleConnection(e.Response, e.Request)
		return nil
	})

	// WebSocket proxy status endpoint
	se.Router.GET("/api/ws/proxy/status", func(e *core.RequestEvent) error {
		stats := wsManager.GetStats()
		return e.JSON(http.StatusOK, stats)
	})

	// WebSocket proxy health check
	se.Router.GET("/api/ws/proxy/health", func(e *core.RequestEvent) error {
		return e.JSON(http.StatusOK, map[string]interface{}{
			"status":    "healthy",
			"timestamp": time.Now().Unix(),
		})
	})

	// WebSocket proxy documentation endpoint
	se.Router.GET("/api/ws/proxy/docs", func(e *core.RequestEvent) error {
		docs := map[string]interface{}{
			"title":       "WebSocket Proxy API",
			"description": "Proxy for NATS WebSocket connections with authentication and session management",
			"version":     "1.0.0",
			"endpoints": map[string]interface{}{
				"websocket": map[string]interface{}{
					"url":    "/api/ws/proxy",
					"method": "GET",
					"description": "WebSocket endpoint for NATS proxy connection",
				},
				"status": map[string]interface{}{
					"url":    "/api/ws/proxy/status",
					"method": "GET",
					"description": "Get WebSocket proxy statistics and status",
				},
				"health": map[string]interface{}{
					"url":    "/api/ws/proxy/health",
					"method": "GET",
					"description": "Health check endpoint",
				},
			},
			"messageTypes": map[string]interface{}{
				"subscribe": map[string]interface{}{
					"type":    "sub",
					"fields":  []string{"subject", "queue (optional)", "request_id (optional)"},
					"example": `{"type": "sub", "subject": "chat.general", "request_id": "req_123"}`,
				},
				"unsubscribe": map[string]interface{}{
					"type":    "unsub",
					"fields":  []string{"subject", "request_id (optional)"},
					"example": `{"type": "unsub", "subject": "chat.general", "request_id": "req_124"}`,
				},
				"publish": map[string]interface{}{
					"type":    "pub",
					"fields":  []string{"subject", "data", "request_id (optional)"},
					"example": `{"type": "pub", "subject": "chat.general", "data": "Hello World!", "request_id": "req_125"}`,
				},
				"message": map[string]interface{}{
					"type":    "msg",
					"fields":  []string{"subject", "data", "timestamp", "stream", "seq"},
					"example": `{"type": "msg", "subject": "chat.general", "data": "Hello World!", "timestamp": 1634567890}`,
				},
				"error": map[string]interface{}{
					"type":    "error",
					"fields":  []string{"error", "request_id (optional)"},
					"example": `{"type": "error", "error": "Invalid message format", "request_id": "req_123"}`,
				},
				"ping": map[string]interface{}{
					"type":    "ping",
					"fields":  []string{"request_id (optional)"},
					"example": `{"type": "ping", "request_id": "ping_123"}`,
				},
				"pong": map[string]interface{}{
					"type":    "pong",
					"fields":  []string{"request_id (optional)"},
					"example": `{"type": "pong", "request_id": "ping_123"}`,
				},
			},
			"features": []string{
				"Real-time message proxying to NATS",
				"Client connection management",
				"Subscription state management",
				"Message routing and filtering",
				"Connection health monitoring",
				"Graceful connection handling",
				"Error reporting and recovery",
			},
		}
		return e.JSON(http.StatusOK, docs)
	})

	log.Println("WebSocket proxy routes registered:")
	log.Println("  WebSocket endpoint: /api/ws/proxy")
	log.Println("  Status endpoint:   /api/ws/proxy/status")
	log.Println("  Health endpoint:    /api/ws/proxy/health")
	log.Println("  Documentation:      /api/ws/proxy/docs")
}