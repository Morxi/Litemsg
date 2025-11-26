package nats

import (
	"fmt"
	"log"
	"time"

	"github.com/nats-io/nats-server/v2/logger"
	"github.com/nats-io/nats-server/v2/server"
)

type ServerConfig struct {
	Host                       string
	Port                       int
	HTTPPort                   int
	WSPort                     int
	NoLog                      bool
	EnableJetStream            bool
	StoreDir                   string
	AccountsJwtDir             string
	EnableNKeysLogging         bool
	EnableNKeysAuth            bool
	NkeysDir                   string
	OperatorKeyFile            string
	SystemAccountKeyFile       string
	SystemUserKeyFile          string
	GenerateDefaultKeys        bool
	AllowOperatorAccountUpdate bool
	AutoResolveNKeys           bool
	NkeysAuthTimeout           int
	AllowAnonymous             bool
	AuthJwtFile                string
	EnableAuthz                bool
	DefaultUserPermissions     string
	LogAuthFailures            bool
	LogAuthSuccess             bool
}

// Server wraps a NATS server with additional configuration
type Server struct {
	ns        *server.Server
	nkeysAuth *NKeysAuth
	cfg       ServerConfig // Store config for URL access
}

// NewServer creates a new NATS server instance
func NewServer(cfg ServerConfig, nkeysAuth *NKeysAuth) (*Server, error) {
	opts := &server.Options{
		Host:      cfg.Host,
		Port:      cfg.Port,
		HTTPPort:  cfg.HTTPPort,
		NoLog:     false,
		NoSigs:    true, // Embedded server should not handle signals
		JetStream: cfg.EnableJetStream,
		Debug:     true,  // Keep debug enabled for now
		Trace:     false, // Enable trace to see protocol details if needed
		StoreDir:  cfg.StoreDir,
		Websocket: server.WebsocketOpts{
			Host:             "0.0.0.0",
			Port:             cfg.WSPort,
			HandshakeTimeout: 10 * time.Second,
			NoTLS:            true,
			// Temporarily disable JWT cookie to get basic WebSocket connection working
			// JWTCookie: "nats_jwt",
		},
	}

	// Configure NKeys authentication settings
	if cfg.EnableNKeysAuth && nkeysAuth != nil {
		if cfg.EnableNKeysLogging {
			log.Printf("[NATSServer] Configuring NKeys authentication")
		}

		// Generate system JWT and configure account-based authentication
		if nkeysAuth.systemAccountKP != nil && nkeysAuth.systemUserKP != nil {
			systemAccountPubKey, err := nkeysAuth.systemAccountKP.PublicKey()
			if err != nil {
				log.Printf("[NATSServer] Failed to get system account public key: %v", err)
			} else {
				systemUserPubKey, err := nkeysAuth.systemUserKP.PublicKey()
				if err != nil {
					log.Printf("[NATSServer] Failed to get system user public key: %v", err)
				} else {
					// Generate system account JWT configuration
					accountJwt, err := nkeysAuth.generateSystemAccountJWT()
					if err != nil {
						log.Printf("[NATSServer] Failed to generate system account JWT: %v", err)
					} else {
						// Set the authorization using the system account JWT
						opts.Authorization = accountJwt

						// Configure system user NKey
						opts.Nkeys = []*server.NkeyUser{
							{
								Nkey: systemUserPubKey,
								Permissions: &server.Permissions{
									Publish:   &server.SubjectPermission{Allow: []string{">"}},
									Subscribe: &server.SubjectPermission{Allow: []string{">"}},
								},
							},
						}

						if cfg.EnableNKeysLogging {
							log.Printf("[NATSServer] Configured system account: %s", systemAccountPubKey)
							log.Printf("[NATSServer] Configured system user: %s", systemUserPubKey)
						}
					}
				}
			}
		}

		// Note: Anonymous connections are automatically disabled when Nkeys or Users are configured
		if cfg.EnableNKeysLogging {
			log.Printf("[NATSServer] NKeys authentication configured, anonymous connections disabled")
		}
	} else {
		if cfg.EnableNKeysLogging {
			log.Printf("[NATSServer] NKeys authentication disabled")
		}
	}

	ns, err := server.NewServer(opts)
	if err != nil {
		if nkeysAuth != nil {
			nkeysAuth.Cleanup()
		}
		return nil, err
	}

	// Configure explicit logger to stdout (only info+ by default)
	l := logger.NewStdLogger(false, false, true, true, true)
	ns.SetLogger(l, false, false)

	return &Server{
		ns:        ns,
		nkeysAuth: nkeysAuth,
		cfg:       cfg,
	}, nil
}

func (s *Server) Start() error {
	// Check if port is already in use (basic check)
	// NATS will fail internally, but the error is swallowed in the goroutine usually.
	// The SetLogger above should help reveal why.

	go s.ns.Start()

	return nil
}

func (s *Server) Stop() error {
	if s.ns != nil {
		s.ns.Shutdown()
	}
	return nil
}

func (s *Server) Shutdown() error {
	return s.Stop()
}

func (s *Server) ClientURL() string {
	if s.ns == nil {
		return ""
	}
	return fmt.Sprintf("nats://%s:%d", "127.0.0.1", s.cfg.Port)
}

func (s *Server) WebSocketURL() string {
	if s.ns == nil {
		return ""
	}
	return fmt.Sprintf("ws://%s:%d", "127.0.0.1", s.cfg.WSPort)
}

func (s *Server) IsNKeysAuthEnabled() bool {
	return s.nkeysAuth != nil && s.nkeysAuth.IsEnabled()
}

func (s *Server) GetNKeysAuth() *NKeysAuth {
	return s.nkeysAuth
}

func (s *Server) GetSystemCredentials() (string, error) {
	if !s.IsNKeysAuthEnabled() || s.nkeysAuth == nil {
		log.Printf("[NATSServer] GetSystemCredentials: NKeys auth disabled or nil")
		return "", nil // No credentials needed if auth is disabled
	}
	log.Printf("[NATSServer] GetSystemCredentials: Calling nkeysAuth.GetSystemCredentials()")
	jwtFile, err := s.nkeysAuth.GetSystemCredentials()
	if err != nil {
		log.Printf("[NATSServer] GetSystemCredentials: Error: %v", err)
		return "", err
	}
	log.Printf("[NATSServer] GetSystemCredentials: Generated JWT file: %s", jwtFile)
	return jwtFile, nil
}

// GetSystemSeed returns the system user NKey seed file path
func (s *Server) GetSystemSeed() (string, error) {
	if !s.IsNKeysAuthEnabled() || s.nkeysAuth == nil {
		log.Printf("[NATSServer] GetSystemSeed: NKeys auth disabled or nil")
		return "", nil // No credentials needed if auth is disabled
	}
	seedFile, err := s.nkeysAuth.GetSystemSeed()
	if err != nil {
		log.Printf("[NATSServer] GetSystemSeed: Error: %v", err)
		return "", err
	}
	log.Printf("[NATSServer] GetSystemSeed: Generated seed file: %s", seedFile)
	return seedFile, nil
}
