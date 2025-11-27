package nats

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/pocketbase/pocketbase/core"
)

type Orchestrator struct {
	servers  map[string]*Server
	consumer *MessageConsumer
	mu       sync.Mutex
	app      core.App
}

func NewOrchestrator(app core.App) *Orchestrator {
	return &Orchestrator{
		servers:  make(map[string]*Server),
		consumer: NewMessageConsumer(app),
		app:      app,
	}
}

func (o *Orchestrator) StartAll() error {
	o.mu.Lock()
	defer o.mu.Unlock()

	log.Println("[Orchestrator] Checking for NATS instances in database...")
	records, err := o.app.FindRecordsByFilter("nats_instances", "", "-created", 0, 0)
	if err != nil {
		return err
	}

	log.Printf("[Orchestrator] Found %d NATS instance configurations.", len(records))

	for _, record := range records {
		if !record.GetBool("enabled") {
			log.Printf("[Orchestrator] Instance '%s' is disabled, skipping.", record.GetString("name"))
			continue
		}
		log.Printf("[Orchestrator] Starting instance '%s'...", record.GetString("name"))
		if err := o.startInstance(record); err != nil {
			log.Printf("[Orchestrator] ERROR: Failed to start NATS instance %s: %v", record.GetString("name"), err)
		} else {
			log.Printf("[Orchestrator] SUCCESS: Started instance '%s'", record.GetString("name"))
		}
	}
	return nil
}

func (o *Orchestrator) StopAll() {
	o.mu.Lock()
	defer o.mu.Unlock()

	// Stop consumer first
	if o.consumer != nil {
		log.Println("[Orchestrator] Stopping message consumer...")
		o.consumer.Stop()
	}

	log.Printf("[Orchestrator] Stopping all %d NATS instances...", len(o.servers))
	for id, srv := range o.servers {
		srv.Shutdown()
		delete(o.servers, id)
	}
}

func (o *Orchestrator) Reload() error {
	log.Println("[Orchestrator] Reloading NATS instances...")
	o.StopAll()
	return o.StartAll()
}

func (o *Orchestrator) startInstance(record *core.Record) error {
	cfg := ServerConfig{
		Host:                       record.GetString("host"),
		Port:                       int(record.GetInt("port")),
		HTTPPort:                   int(record.GetInt("http_port")),
		WSPort:                     int(record.GetInt("ws_port")),
		EnableJetStream:            record.GetBool("enable_jetstream"),
		StoreDir:                   record.GetString("store_dir"),
		EnableNKeysAuth:            record.GetBool("enable_nkeys_auth"),
		OperatorKeyFile:            record.GetString("operator_key_file"),
		SystemAccountKeyFile:       record.GetString("system_account_key_file"),
		SystemUserKeyFile:          record.GetString("system_user_key_file"),
		AccountsJwtDir:             record.GetString("accounts_jwt_dir"),
		NkeysDir:                   record.GetString("nkeys_dir"),
		AllowOperatorAccountUpdate: record.GetBool("allow_operator_account_update"),
		AutoResolveNKeys:           record.GetBool("auto_resolve_nkeys"),
		GenerateDefaultKeys:        record.GetBool("generate_default_keys"),
		NkeysAuthTimeout:           int(record.GetInt("nkeys_auth_timeout")),
		AllowAnonymous:             record.GetBool("allow_anonymous"),
		AuthJwtFile:                record.GetString("auth_jwt_file"),
		EnableAuthz:                record.GetBool("enable_authz"),
		DefaultUserPermissions:     record.GetString("default_user_permissions"),
		EnableNKeysLogging:         record.GetBool("enable_nkeys_logging"),
		LogAuthFailures:            record.GetBool("log_auth_failures"),
		LogAuthSuccess:             record.GetBool("log_auth_success"),
	}

	log.Printf("[Orchestrator] Config: Host=%s, Port=%d, JS=%v, Store=%s, NKeys=%v",
		cfg.Host, cfg.Port, cfg.EnableJetStream, cfg.StoreDir, cfg.EnableNKeysAuth)

	// Create NKeys authentication if enabled
	var nkeysAuth *NKeysAuth
	if cfg.EnableNKeysAuth {
		var err error
		nkeysAuth, err = NewNKeysAuth(cfg)
		if err != nil {
			log.Printf("[Orchestrator] Failed to setup NKeys authentication: %v", err)
			// Continue without NKeys auth - server will still work
		}
	}

	srv, err := NewServer(cfg, nkeysAuth)
	if err != nil {
		if nkeysAuth != nil {
			nkeysAuth.Cleanup()
		}
		return err
	}

	if err := srv.Start(); err != nil {
		return err
	}

	o.servers[record.Id] = srv

	// Configure Streams if JetStream is enabled
	if cfg.EnableJetStream {
		if err := o.configureStreams(record, srv); err != nil {
			log.Printf("[Orchestrator] Warning: Failed to configure streams for %s: %v", record.GetString("name"), err)
		}

		// Start message consumer for this instance (if it's the default instance)
		if record.GetString("name") == "default" {
			go o.startConsumerForInstance(srv)
		}
	}

	return nil
}

func (o *Orchestrator) startConsumerForInstance(srv *Server) {
	// Wait a bit for the server to be fully ready
	time.Sleep(2 * time.Second)

	log.Println("[Orchestrator] Starting message consumer...")

	// Connect consumer to the NATS instance with system credentials
	var credentialsFile string
	
	// Try to get full credentials (JWT) first - required for Operator mode
	if jwtFile, err := srv.GetSystemCredentials(); err == nil && jwtFile != "" {
		credentialsFile = jwtFile
		log.Printf("[Orchestrator] Using system credentials (JWT) for consumer: %s", jwtFile)
	} else if srv.IsNKeysAuthEnabled() {
		// Fallback to system seed file for consumer authentication (Legacy/Simple NKey)
		if seedFile, err := srv.GetSystemSeed(); err == nil && seedFile != "" {
			// Pass the seed file directly for NKeys authentication
			credentialsFile = seedFile
			log.Printf("[Orchestrator] Using system seed file for consumer: %s", seedFile)
		} else {
			log.Printf("[Orchestrator] Failed to get system seed: %v", err)
		}
	}

	if err := o.consumer.Connect(srv.ClientURL(), credentialsFile); err != nil {
		log.Printf("[Orchestrator] Failed to connect consumer: %v", err)
		return
	}

	// Start consuming from CHAT_MESSAGES stream
	if err := o.consumer.StartConsumer("", ""); err != nil {
		log.Printf("[Orchestrator] Failed to start consumer: %v", err)
		return
	}

	log.Println("[Orchestrator] Message consumer started successfully")
}

func (o *Orchestrator) GetConsumerStatus() map[string]interface{} {
	if o.consumer == nil {
		return map[string]interface{}{"error": "consumer not initialized"}
	}
	return o.consumer.GetStatus()
}

func (o *Orchestrator) configureStreams(instanceRecord *core.Record, srv *Server) error {

	// Build connection options
	opts := []nats.Option{}

	// Get system JWT and seed for authentication
	jwtFile, err := srv.GetSystemCredentials()
	if err != nil {
		log.Printf("[Orchestrator] Failed to get system JWT: %v", err)
		return err
	}

	seedFile, err := srv.GetSystemSeed()
	if err != nil {
		log.Printf("[Orchestrator] Failed to get system seed: %v", err)
		return err
	}

	if jwtFile != "" && seedFile != "" {
		// Use JWT and seed files for authentication
		opts = append(opts, nats.UserCredentials(jwtFile, seedFile))
		log.Printf("[Orchestrator] Using JWT and seed files for stream configuration")
	}

	// Connect to the new server to configure streams
	nc, err := nats.Connect(srv.ClientURL(), opts...)
	if err != nil {
		return err
	}
	defer nc.Close()

	js, err := nc.JetStream()
	if err != nil {
		return err
	}

	streams, err := o.app.FindRecordsByFilter("nats_streams", "instance = {:id}", "-created", 0, 0, map[string]interface{}{"id": instanceRecord.Id})
	if err != nil {
		return err
	}

	log.Printf("[Orchestrator] Found %d streams for instance '%s'", len(streams), instanceRecord.GetString("name"))

	for _, stream := range streams {
		var subjects []string

		jsonBytes, _ := json.Marshal(stream.Get("subjects"))
		_ = json.Unmarshal(jsonBytes, &subjects)

		storageType := nats.FileStorage
		if stream.GetString("storage") == "Memory" {
			storageType = nats.MemoryStorage
		}

		cfg := &nats.StreamConfig{
			Name:     stream.GetString("name"),
			Subjects: subjects,
			Storage:  storageType,
		}

		if _, err := js.AddStream(cfg); err != nil {
			log.Printf("[Orchestrator] Error adding stream %s: %v", cfg.Name, err)
		} else {
			log.Printf("[Orchestrator] Configured stream %s", cfg.Name)
		}
	}

	return nil
}

func (o *Orchestrator) EnsureChannelConsumer(channelID string) error {
	if o.consumer == nil {
		return fmt.Errorf("consumer not initialized")
	}
	return o.consumer.EnsureChannel(channelID)
}

func (o *Orchestrator) RemoveChannel(channelID string) error {
	if o.consumer == nil {
		return fmt.Errorf("consumer not initialized")
	}
	return o.consumer.RemoveChannel(channelID)
}

func (o *Orchestrator) GetSystemAccountKey() (string, error) {
	o.mu.Lock()
	defer o.mu.Unlock()

	// Find the default NATS instance (or first available)
	for _, srv := range o.servers {
		if srv != nil && srv.IsNKeysAuthEnabled() {
			nkeysAuth := srv.GetNKeysAuth()
			if nkeysAuth != nil {
				// Get the system account key pair
				stats := nkeysAuth.GetAuthStats()
				
				// Try to get the explicitly configured file
				if seedFile, ok := stats["system_account_key_file"].(string); ok && seedFile != "" {
					// Read the seed from file
					if keyData, err := os.ReadFile(seedFile); err == nil {
						return string(keyData), nil
					} else {
						log.Printf("[Orchestrator] Warning: Failed to read system account key file %s: %v. Trying fallback...", seedFile, err)
					}
				}
				
				// Fallback: Try to find it in the nkeys directory
				if nkeysDir, ok := stats["nkeys_dir"].(string); ok && nkeysDir != "" {
					fallbackPath := filepath.Join(nkeysDir, "system_account.nk")
					if keyData, err := os.ReadFile(fallbackPath); err == nil {
						log.Printf("[Orchestrator] Found system account key at fallback path: %s", fallbackPath)
						return string(keyData), nil
					}
				}
			}
		}
	}

	return "", fmt.Errorf("no NATS instance with system account key found")
}

// GetServers returns all NATS servers
func (o *Orchestrator) GetServers() []*Server {
	o.mu.Lock()
	defer o.mu.Unlock()

	servers := make([]*Server, 0, len(o.servers))
	for _, srv := range o.servers {
		servers = append(servers, srv)
	}
	return servers
}
