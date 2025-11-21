package routes

import (
	"context"
	"net/http"
	"time"

	"github.com/morxi/NiteChat/internal/federation"
	"github.com/pocketbase/pocketbase/core"
)

// RegisterFederationRoutes registers federation management routes
func RegisterFederationRoutes(se *core.ServeEvent, federationManager *federation.FederationManager) {
	// Get federation status
	se.Router.GET("/api/federation/status", func(e *core.RequestEvent) error {
		return e.JSON(http.StatusOK, federationManager.GetFederationStatus())
	})

	// Get connected sites
	se.Router.GET("/api/federation/sites", func(e *core.RequestEvent) error {
		sites := federationManager.GetConnectedSites()
		return e.JSON(http.StatusOK, map[string]interface{}{
			"connected_sites": sites,
			"total":           len(sites),
		})
	})

	// Get specific site connection status
	se.Router.GET("/api/federation/sites/{siteName}", func(e *core.RequestEvent) error {
		siteName := e.Request.PathValue("siteName")
		if siteName == "" {
			return e.BadRequestError("Site name is required", nil)
		}

		site := federationManager.GetSiteConnectionStatus(siteName)
		if site == nil {
			return e.NotFoundError("Site not found", nil)
		}

		return e.JSON(http.StatusOK, site)
	})

	// Connect to a federated site
	se.Router.POST("/api/federation/sites/{siteName}/connect", func(e *core.RequestEvent) error {
		siteName := e.Request.PathValue("siteName")
		if siteName == "" {
			return e.BadRequestError("Site name is required", nil)
		}

		// Check if already connected
		if status := federationManager.GetSiteConnectionStatus(siteName); status != nil && status.Active {
			return e.BadRequestError("Already connected to site", nil)
		}

		// Attempt connection with timeout
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()

		if err := federationManager.ConnectToFederatedSite(ctx, siteName); err != nil {
			return e.InternalServerError("Failed to connect to federated site", err)
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"message":  "Successfully connected to federated site",
			"site":     siteName,
			"status":   "connected",
		})
	})

	// Disconnect from a federated site
	se.Router.POST("/api/federation/sites/{siteName}/disconnect", func(e *core.RequestEvent) error {
		siteName := e.Request.PathValue("siteName")
		if siteName == "" {
			return e.BadRequestError("Site name is required", nil)
		}

		// Check if connected
		if status := federationManager.GetSiteConnectionStatus(siteName); status == nil {
			return e.NotFoundError("Site not connected", nil)
		}

		if err := federationManager.DisconnectFromFederatedSite(siteName); err != nil {
			return e.InternalServerError("Failed to disconnect from federated site", err)
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"message": "Successfully disconnected from federated site",
			"site":    siteName,
			"status":  "disconnected",
		})
	})

	// Send test message to a federated site
	se.Router.POST("/api/federation/sites/{siteName}/test", func(e *core.RequestEvent) error {
		siteName := e.Request.PathValue("siteName")
		if siteName == "" {
			return e.BadRequestError("Site name is required", nil)
		}

		// Check if connected
		if status := federationManager.GetSiteConnectionStatus(siteName); status == nil || !status.Active {
			return e.BadRequestError("Site not connected", nil)
		}

		// Test message payload
		data := []byte("{\"type\":\"test\",\"message\":\"Federation test message\"}")

		if err := federationManager.PublishToSite(siteName, "federation.test", data); err != nil {
			return e.InternalServerError("Failed to send test message", err)
		}

		return e.JSON(http.StatusOK, map[string]interface{}{
			"message": "Test message sent successfully",
			"site":    siteName,
		})
	})

	// Broadcast message to all connected federated sites
	se.Router.POST("/api/federation/broadcast", func(e *core.RequestEvent) error {
		var request struct {
			Message string `json:"message"`
			Subject string `json:"subject"`
		}

		if err := e.BindBody(&request); err != nil {
			return e.BadRequestError("Invalid request body", err)
		}

		if request.Message == "" {
			return e.BadRequestError("Message is required", nil)
		}

		if request.Subject == "" {
			request.Subject = "federation.broadcast"
		}

		// Create broadcast message
		data := []byte(request.Message)

		if err := federationManager.BroadcastToFederation(request.Subject, data); err != nil {
			return e.InternalServerError("Failed to broadcast message", err)
		}

		sites := federationManager.GetConnectedSites()
		return e.JSON(http.StatusOK, map[string]interface{}{
			"message":        "Broadcast sent successfully",
			"subject":        request.Subject,
			"sites_reached":  len(sites),
			"connected_sites": sites,
		})
	})

	// Get current site information
	se.Router.GET("/api/federation/current-site", func(e *core.RequestEvent) error {
		currentSite := federationManager.GetCurrentSite()
		return e.JSON(http.StatusOK, map[string]interface{}{
			"current_site": currentSite,
			"site_configured": currentSite != "",
		})
	})
}