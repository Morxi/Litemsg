package bootstrap

import (
	"log"
	"time"

	"github.com/morxi/NiteChat/internal/nats"
	"github.com/morxi/NiteChat/internal/session"
	"github.com/pocketbase/pocketbase/core"
)

// InitializeNATSKVSystem initializes the NATS KV system and related services
func InitializeNATSKVSystem(app core.App, natsManager *nats.Manager) error {
	if natsManager == nil {
		log.Println("[NATSKVBootstrap] NATS manager is nil, skipping KV system initialization")
		return nil
	}

	log.Println("[NATSKVBootstrap] Initializing NATS KV system...")

	// Wait for NATS to be fully connected
	maxRetries := 30
	retryInterval := 2 * time.Second

	for i := 0; i < maxRetries; i++ {
		if natsManager.IsConnected() {
			log.Println("[NATSKVBootstrap] NATS is connected, proceeding with KV initialization")
			break
		}

		if i == maxRetries-1 {
			log.Println("[NATSKVBootstrap] Warning: NATS not connected after maximum retries, KV system may not be fully functional")
			return nil
		}

		log.Printf("[NATSKVBootstrap] Waiting for NATS connection... (%d/%d)", i+1, maxRetries)
		time.Sleep(retryInterval)
	}

	// Initialize Session Manager with KV support
	sessionManager := session.NewSessionManager(app, natsManager)
	if err := sessionManager.Start(); err != nil {
		log.Printf("[NATSKVBootstrap] Error starting session manager: %v", err)
		return err
	}

	// Verify KV Manager is available
	kvManager := natsManager.GetKVManager()
	if kvManager == nil {
		log.Println("[NATSKVBootstrap] Warning: KV Manager not available")
	} else {
		log.Println("[NATSKVBootstrap] KV Manager initialized successfully")

		// Check KV store status
		status, err := kvManager.GetStoreStatus()
		if err != nil {
			log.Printf("[NATSKVBootstrap] Warning: Failed to get KV store status: %v", err)
		} else {
			log.Printf("[NATSKVBootstrap] KV Store Status: %+v", status)
		}

		// Perform initial cleanup of expired entries
		go func() {
			time.Sleep(5 * time.Second) // Wait a bit after startup
			log.Println("[NATSKVBootstrap] Performing initial cleanup of expired KV entries...")

			if err := kvManager.CleanupExpiredSessions(); err != nil {
				log.Printf("[NATSKVBootstrap] Warning: Failed to cleanup expired sessions: %v", err)
			} else {
				log.Println("[NATSKVBootstrap] Initial session cleanup completed")
			}

			if err := kvManager.CleanupExpiredChannels(); err != nil {
				log.Printf("[NATSKVBootstrap] Warning: Failed to cleanup expired channels: %v", err)
			} else {
				log.Println("[NATSKVBootstrap] Initial channel cleanup completed")
			}
		}()
	}

	// Verify Temp Channel Manager is available
	tempChannelManager := natsManager.GetTempChannelManager()
	if tempChannelManager == nil {
		log.Println("[NATSKVBootstrap] Warning: Temp Channel Manager not available")
	} else {
		log.Println("[NATSKVBootstrap] Temp Channel Manager initialized successfully")
	}

	// Setup periodic cleanup routine
	go startPeriodicCleanup(sessionManager, kvManager, tempChannelManager)

	// Store managers in app context for later access
	// Note: PocketBase doesn't have SetData/GetData, these managers should be accessed via dependency injection

	log.Println("[NATSKVBootstrap] NATS KV system initialization completed")
	return nil
}

// startPeriodicCleanup starts a background routine for periodic cleanup
func startPeriodicCleanup(sessionManager *session.SessionManager, kvManager *nats.KVManager, tempChannelManager *nats.TempChannelManager) {
	log.Println("[NATSKVBootstrap] Starting periodic cleanup routine")

	ticker := time.NewTicker(6 * time.Hour) // Run cleanup every 6 hours
	defer ticker.Stop()

	// Initial cleanup after 30 minutes
	time.Sleep(30 * time.Minute)
	performCleanup(sessionManager, kvManager, tempChannelManager, "initial")

	for {
		select {
		case <-ticker.C:
			performCleanup(sessionManager, kvManager, tempChannelManager, "scheduled")
		}
	}
}

// performCleanup performs cleanup of expired sessions and channels
func performCleanup(sessionManager *session.SessionManager, kvManager *nats.KVManager, tempChannelManager *nats.TempChannelManager, cleanupType string) {
	log.Printf("[NATSKVBootstrap] Starting %s cleanup of expired entries", cleanupType)

	// Session cleanup
	if sessionManager != nil {
		if err := sessionManager.ForceCleanupAll(); err != nil {
			log.Printf("[NATSKVBootstrap] Error during session cleanup: %v", err)
		} else {
			log.Printf("[NATSKVBootstrap] Session cleanup completed")
		}
	}

	// KV store cleanup
	if kvManager != nil {
		if err := kvManager.CleanupExpiredSessions(); err != nil {
			log.Printf("[NATSKVBootstrap] Error during KV session cleanup: %v", err)
		} else {
			log.Printf("[NATSKVBootstrap] KV session cleanup completed")
		}

		if err := kvManager.CleanupExpiredChannels(); err != nil {
			log.Printf("[NATSKVBootstrap] Error during KV channel cleanup: %v", err)
		} else {
			log.Printf("[NATSKVBootstrap] KV channel cleanup completed")
		}
	}

	// Temp channel cleanup (handled by temp channel manager's own routine)
	if tempChannelManager != nil {
		log.Printf("[NATSKVBootstrap] Temp channel cleanup handled by internal routine")
	}

	log.Printf("[NATSKVBootstrap] %s cleanup completed", cleanupType)
}

// GetSessionManager retrieves the session manager (should be passed via dependency injection)
func GetSessionManager(app core.App) *session.SessionManager {
	// This should be implemented via dependency injection pattern
	return nil
}

// GetKVManager retrieves the KV manager (should be passed via dependency injection)
func GetKVManager(app core.App) *nats.KVManager {
	// This should be implemented via dependency injection pattern
	return nil
}

// GetTempChannelManager retrieves the temp channel manager (should be passed via dependency injection)
func GetTempChannelManager(app core.App) *nats.TempChannelManager {
	// This should be implemented via dependency injection pattern
	return nil
}

// ShutdownNATSKVSystem gracefully shuts down the NATS KV system
func ShutdownNATSKVSystem(app core.App) {
	log.Println("[NATSKVBootstrap] Shutting down NATS KV system...")

	// Stop session manager
	if sessionManager := GetSessionManager(app); sessionManager != nil {
		sessionManager.Stop()
		log.Println("[NATSKVBootstrap] Session manager stopped")
	}

	// KV manager and temp channel manager are automatically cleaned up when NATS manager disconnects

	log.Println("[NATSKVBootstrap] NATS KV system shutdown completed")
}