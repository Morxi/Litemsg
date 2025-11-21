package federation

import (
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/pocketbase/pocketbase/core"
)

// FederatedSite represents a remote federated site
type FederatedSite struct {
	Name       string     `json:"name"`
	Connections []string   `json:"connections"`
	NC         *nats.Conn `json:"-"`
	LastSeen   time.Time  `json:"last_seen"`
	Active     bool       `json:"active"`
}

// FederationManager handles connections to federated sites
type FederationManager struct {
	sites       map[string]*FederatedSite
	resolver    *DNSResolver
	mu          sync.RWMutex
	app         core.App
	connected   bool
	currentSite string
}

// NewFederationManager creates a new federation manager
func NewFederationManager(app core.App) *FederationManager {
	return &FederationManager{
		sites:     make(map[string]*FederatedSite),
		resolver:  NewDNSResolver().WithTimeout(5 * time.Second),
		app:       app,
		connected: false,
	}
}

// SetCurrentSite sets the current site name for federation
func (fm *FederationManager) SetCurrentSite(siteName string) {
	fm.mu.Lock()
	defer fm.mu.Unlock()
	fm.currentSite = siteName
	log.Printf("[Federation] Current site set to: %s", siteName)
}

// GetCurrentSite returns the current site name
func (fm *FederationManager) GetCurrentSite() string {
	fm.mu.RLock()
	defer fm.mu.RUnlock()
	return fm.currentSite
}

// ConnectToFederatedSite attempts to connect to a federated site
func (fm *FederationManager) ConnectToFederatedSite(ctx context.Context, siteName string) error {
	fm.mu.Lock()
	defer fm.mu.Unlock()

	// Don't connect to self
	if siteName == fm.currentSite {
		return fmt.Errorf("cannot connect to self: %s", siteName)
	}

	// Check if already connected
	if site, exists := fm.sites[siteName]; exists && site.Active {
		return fmt.Errorf("already connected to site: %s", siteName)
	}

	log.Printf("[Federation] Attempting to connect to federated site: %s", siteName)

	// Resolve site connections
	connections, err := fm.resolver.ResolveFederationSite(ctx, siteName)
	if err != nil {
		return fmt.Errorf("failed to resolve federated site %s: %w", siteName, err)
	}

	if len(connections) == 0 {
		return fmt.Errorf("no connection endpoints found for site: %s", siteName)
	}

	// Try to connect to each endpoint
	var lastErr error
	for _, connection := range connections {
		nc, err := nats.Connect(connection,
			nats.Name(fmt.Sprintf("federated-%s-%s", fm.currentSite, siteName)),
			nats.ReconnectWait(2*time.Second),
			nats.MaxReconnects(5),
			nats.DisconnectErrHandler(func(nc *nats.Conn, err error) {
				log.Printf("[Federation] Disconnected from %s: %v", siteName, err)
				fm.markSiteInactive(siteName)
			}),
			nats.ReconnectHandler(func(nc *nats.Conn) {
				log.Printf("[Federation] Reconnected to %s", siteName)
				fm.markSiteActive(siteName)
			}),
		)

		if err != nil {
			lastErr = err
			log.Printf("[Federation] Failed to connect to %s via %s: %v", siteName, connection, err)
			continue
		}

		// Success! Store the connection
		site := &FederatedSite{
			Name:       siteName,
			Connections: connections,
			NC:         nc,
			LastSeen:   time.Now(),
			Active:     true,
		}

		fm.sites[siteName] = site
		log.Printf("[Federation] Successfully connected to %s via %s", siteName, connection)

		// Setup federated subscriptions
		go fm.setupFederatedSubscriptions(siteName, nc)

		return nil
	}

	return fmt.Errorf("failed to connect to any endpoint for site %s: %w", siteName, lastErr)
}

// DisconnectFromFederatedSite disconnects from a federated site
func (fm *FederationManager) DisconnectFromFederatedSite(siteName string) error {
	fm.mu.Lock()
	defer fm.mu.Unlock()

	site, exists := fm.sites[siteName]
	if !exists {
		return fmt.Errorf("not connected to site: %s", siteName)
	}

	if site.NC != nil {
		site.NC.Close()
	}

	delete(fm.sites, siteName)
	log.Printf("[Federation] Disconnected from site: %s", siteName)

	return nil
}

// GetConnectedSites returns a list of connected federated sites
func (fm *FederationManager) GetConnectedSites() []string {
	fm.mu.RLock()
	defer fm.mu.RUnlock()

	var sites []string
	for name, site := range fm.sites {
		if site.Active {
			sites = append(sites, name)
		}
	}

	return sites
}

// PublishToSite publishes a message to a specific federated site
func (fm *FederationManager) PublishToSite(siteName, subject string, data []byte) error {
	fm.mu.RLock()
	site, exists := fm.sites[siteName]
	fm.mu.RUnlock()

	if !exists {
		return fmt.Errorf("not connected to site: %s", siteName)
	}

	if !site.Active || site.NC == nil {
		return fmt.Errorf("connection to site %s is not active", siteName)
	}

	return site.NC.Publish(subject, data)
}

// BroadcastToFederation broadcasts a message to all connected federated sites
func (fm *FederationManager) BroadcastToFederation(subject string, data []byte) error {
	fm.mu.RLock()
	defer fm.mu.RUnlock()

	var lastErr error
	for name, site := range fm.sites {
		if site.Active && site.NC != nil {
			if err := site.NC.Publish(subject, data); err != nil {
				log.Printf("[Federation] Failed to broadcast to %s: %v", name, err)
				lastErr = err
			}
		}
	}

	return lastErr
}

// GetSiteConnectionStatus returns the connection status for a specific site
func (fm *FederationManager) GetSiteConnectionStatus(siteName string) *FederatedSite {
	fm.mu.RLock()
	defer fm.mu.RUnlock()

	site, exists := fm.sites[siteName]
	if !exists {
		return nil
	}

	// Return a copy without the NATS connection
	return &FederatedSite{
		Name:       site.Name,
		Connections: site.Connections,
		LastSeen:   site.LastSeen,
		Active:     site.Active,
	}
}

// GetFederationStatus returns overall federation status
func (fm *FederationManager) GetFederationStatus() map[string]interface{} {
	fm.mu.RLock()
	defer fm.mu.RUnlock()

	sites := make(map[string]interface{})
	for name, site := range fm.sites {
		sites[name] = map[string]interface{}{
			"active":     site.Active,
			"last_seen":  site.LastSeen,
			"connected":  site.NC != nil && !site.NC.IsClosed(),
		}
	}

	return map[string]interface{}{
		"current_site": fm.currentSite,
		"connected":    fm.connected,
		"sites":        sites,
		"total_sites":  len(sites),
	}
}

// Shutdown shuts down all federated connections
func (fm *FederationManager) Shutdown() {
	fm.mu.Lock()
	defer fm.mu.Unlock()

	log.Printf("[Federation] Shutting down federation manager, disconnecting from %d sites", len(fm.sites))

	for name, site := range fm.sites {
		if site.NC != nil {
			site.NC.Close()
		}
		log.Printf("[Federation] Disconnected from %s", name)
	}

	fm.sites = make(map[string]*FederatedSite)
	fm.connected = false
}

// markSiteActive marks a site as active
func (fm *FederationManager) markSiteActive(siteName string) {
	fm.mu.Lock()
	defer fm.mu.Unlock()

	if site, exists := fm.sites[siteName]; exists {
		site.Active = true
		site.LastSeen = time.Now()
	}
}

// markSiteInactive marks a site as inactive
func (fm *FederationManager) markSiteInactive(siteName string) {
	fm.mu.Lock()
	defer fm.mu.Unlock()

	if site, exists := fm.sites[siteName]; exists {
		site.Active = false
	}
}

// setupFederatedSubscriptions sets up subscriptions for federated messages
func (fm *FederationManager) setupFederatedSubscriptions(siteName string, nc *nats.Conn) {
	log.Printf("[Federation] Setting up federated subscriptions for site: %s", siteName)

	// Subscribe to federated messages from this site
	subject := fmt.Sprintf("federation.%s.>", siteName)

	_, err := nc.Subscribe(subject, func(msg *nats.Msg) {
		log.Printf("[Federation] Received federated message from %s: %s", siteName, msg.Subject)
		// TODO: Process federated messages
		// This would involve validating signatures and relaying to local channels
	})

	if err != nil {
		log.Printf("[Federation] Failed to subscribe to federated messages from %s: %v", siteName, err)
	} else {
		log.Printf("[Federation] Subscribed to federated messages from %s: %s", siteName, subject)
	}
}