//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g ./main.go -o ../docs --parseDependency --parseInternal"

package main

import (
	"context"
	"log"
	"os"
	"strings"
	"time"

	"github.com/morxi/NiteChat/internal/api"
	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/bootstrap"
	"github.com/morxi/NiteChat/internal/federation"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/morxi/NiteChat/internal/notifications"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// @title NiteChat API
// @version 1.0
// @description A lightweight messaging application with ed25519 signature authentication
// @termsOfService http://swagger.io/terms/

// @contact.name API Support
// @contact.email support@litmsg.com

// @license.name MIT
// @license.url https://opensource.org/licenses/MIT

// @host localhost:8090
// @BasePath /

// @securityDefinitions.apikey ApiKeyAuth
// @in header
// @name X-Pubkey
// @name X-Signature
// @name X-Timestamp

func main() {
	app := pocketbase.New()

	// Initialize NATS Orchestrator
	orchestrator := nats.NewOrchestrator(app)

	// Global NATS Manager for the API
	natsManager := nats.NewManager(app)

	// Initialize Federation Manager
	federationManager := federation.NewFederationManager(app)

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		// 1. Ensure Database Schema
		if err := bootstrap.EnsureCollections(app); err != nil {
			return err
		}

		// Initialize Notifications Manager
		notifManager, err := notifications.NewManager(app)
		if err != nil {
			log.Printf("Warning: Failed to initialize notification manager: %v", err)
		}

		// 2. Get site name and initialize federation
		siteName := "litmsg.local" // Default fallback
		if siteConfig, err := app.FindFirstRecordByData("app_config", "key", "site_name"); err == nil && siteConfig != nil {
			siteName = siteConfig.GetString("value")
		}
		federationManager.SetCurrentSite(siteName)
		log.Printf("Site name set to: %s", siteName)

		// 3. Start NATS Instances from DB
		if err := orchestrator.StartAll(); err != nil {
			log.Printf("Warning: Failed to start some NATS instances: %v", err)
		}

		// 4. Auto-connect to federated sites
		go func() {
			// Wait a bit for NATS to be ready
			time.Sleep(3 * time.Second)

			log.Println("Checking for federated sites to connect...")
			federatedSites, err := app.FindRecordsByFilter("federated_sites", "enabled = true && auto_connect = true", "", 0, 0)
			if err != nil {
				log.Printf("Error loading federated sites: %v", err)
				return
			}

			log.Printf("Found %d federated sites to auto-connect", len(federatedSites))
			for _, siteRecord := range federatedSites {
				remoteSiteName := siteRecord.GetString("name")
				if remoteSiteName == siteName {
					continue // Skip self
				}

				log.Printf("Attempting to auto-connect to federated site: %s", remoteSiteName)
				ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
				if err := federationManager.ConnectToFederatedSite(ctx, remoteSiteName); err != nil {
					log.Printf("Failed to connect to federated site %s: %v", remoteSiteName, err)
				}
				cancel()
			}
		}()

		// 5. Watch for changes in nats_instances and nats_streams to reload
		reloadFunc := func(e *core.RecordEvent) error {
			if err := e.Next(); err != nil {
				return err
			}
			log.Println("Configuration changed, reloading NATS instances...")
			return orchestrator.Reload()
		}

		app.OnRecordCreate("nats_instances", "nats_streams").BindFunc(reloadFunc)
		app.OnRecordUpdate("nats_instances", "nats_streams").BindFunc(reloadFunc)
		app.OnRecordDelete("nats_instances", "nats_streams").BindFunc(reloadFunc)

		// 4. Start permission cache cleanup task
		go func() {
			ticker := time.NewTicker(10 * time.Minute) // Clean cache every 10 minutes
			defer ticker.Stop()

			for range ticker.C {
				auth.CleanExpiredCache()
				log.Println("Permission cache cleaned up")
			}
		}()

		// 5. Auto-connect the API manager to the "default" instance if available
		go func() {
			for {
				if err := natsManager.Connect("nats://127.0.0.1:4222"); err != nil {
					log.Printf("API Manager: Connection failed (%v), retrying in 2s...", err)
					time.Sleep(2 * time.Second)
					continue
				}
				log.Printf("API Manager: Connected to NATS")

			// Initialize NATS KV System
			if err := bootstrap.InitializeNATSKVSystem(app, natsManager); err != nil {
				log.Printf("Warning: Failed to initialize NATS KV system: %v", err)
			} else {
				log.Println("NATS KV system initialized successfully")
			}

			// Store managers in app context for route access
			app.Store().Set("natsManager", natsManager)
				
				// Start Notification Consumer
				if notifManager != nil {
					if err := notifManager.StartConsumer("nats://127.0.0.1:4222"); err != nil {
						log.Printf("Failed to start notification consumer: %v", err)
					}
				}
				break
			}
		}()

		// Register API routes
		api.RegisterRoutes(se, natsManager, orchestrator, notifManager, federationManager)

		// Serve static files (fallback for SPA)
		// Only handle requests that don't start with /api/ or /_/
		se.Router.GET("/{path...}", func(e *core.RequestEvent) error {
			if strings.HasPrefix(e.Request.URL.Path, "/api/") || 
			   strings.HasPrefix(e.Request.URL.Path, "/_/") {
				return e.Next()
			}
			return apis.Static(os.DirFS("./frontend/dist"), false)(e)
		})

		return se.Next()
	})

	app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
		// Shutdown federation first
		federationManager.Shutdown()
		// Then shutdown NATS
		orchestrator.StopAll()
		return e.Next()
	})

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
