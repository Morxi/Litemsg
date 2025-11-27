//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g ./main.go -o ../docs --parseDependency --parseInternal"

package main

import (
	"log"
	"os"
	"strings"
	"time"

	"github.com/morxi/NiteChat/internal/api"
	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/bootstrap"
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

		// Initialize NATS Hook Manager for real-time data changes
		hookManager := nats.NewHookManager(app, natsManager)
		hookManager.RegisterHooks()
		log.Println("[Main] NATS Hook Manager initialized")

		// 2. Start NATS Instances from DB
		if err := orchestrator.StartAll(); err != nil {
			log.Printf("Warning: Failed to start some NATS instances: %v", err)
		}

		// 3. Watch for changes in nats_instances and nats_streams to reload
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
				// Use system credentials (JWT) or seed file for authentication
				var credentialsFile string
				if servers := orchestrator.GetServers(); len(servers) > 0 {
					defaultServer := servers[0]
					
					// Prefer JWT credentials (Operator mode)
					if jwtFile, err := defaultServer.GetSystemCredentials(); err == nil && jwtFile != "" {
						credentialsFile = jwtFile
						log.Printf("API Manager: Using system JWT credentials: %s", jwtFile)
					} else if seedFile, err := defaultServer.GetSystemSeed(); err == nil && seedFile != "" {
						// Fallback to seed (Legacy mode)
						credentialsFile = seedFile
						log.Printf("API Manager: Using system seed file: %s", seedFile)
					}
				}

				if err := natsManager.Connect("nats://127.0.0.1:4222", credentialsFile); err != nil {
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
					if err := notifManager.StartConsumer("nats://127.0.0.1:4222", credentialsFile); err != nil {
						log.Printf("Failed to start notification consumer: %v", err)
					}
				}
				break
			}
		}()

		// Register API routes
		api.RegisterRoutes(se, natsManager, orchestrator, notifManager)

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
		// Shutdown NATS
		orchestrator.StopAll()
		return e.Next()
	})

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
