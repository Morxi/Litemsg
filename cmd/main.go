//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g ../internal/api/routes/auth.go --output docs"

package main

import (
	"log"
	"os"
	"strings"
	"time"

	"github.com/morxi/NiteChat/internal/api"
	"github.com/morxi/NiteChat/internal/bootstrap"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/morxi/NiteChat/internal/notifications"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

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

		// 4. Auto-connect the API manager to the "default" instance if available
		go func() {
			for {
				if err := natsManager.Connect("nats://127.0.0.1:4222"); err != nil {
					log.Printf("API Manager: Connection failed (%v), retrying in 2s...", err)
					time.Sleep(2 * time.Second)
					continue
				}
				log.Printf("API Manager: Connected to NATS")
				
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
		orchestrator.StopAll()
		return e.Next()
	})

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
