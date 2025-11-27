package nats

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/nats-io/jwt/v2"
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
		Debug:     false, // Keep debug enabled for now
		Trace:     false, // Enable trace to see protocol details if needed
		TraceVerbose: true,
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
					accountJwtPath := filepath.Join(cfg.AccountsJwtDir, "system_account.jwt")
					var accountJwt string
					// Always regenerate system account JWT
					accountJwt, err = nkeysAuth.generateSystemAccountJWT()
					if err != nil {
						log.Printf("[NATSServer] Failed to generate system account JWT: %v", err)
					} else if cfg.AccountsJwtDir != "" {
						if err := os.MkdirAll(cfg.AccountsJwtDir, 0700); err == nil {
							if writeErr := os.WriteFile(accountJwtPath, []byte(accountJwt), 0600); writeErr != nil && cfg.EnableNKeysLogging {
								log.Printf("[NATSServer] Warning: Unable to persist %s: %v", accountJwtPath, writeErr)
							}
						}
					}

					if accountJwt != "" {
						mr := &server.MemAccResolver{}
						if err := mr.Store(systemAccountPubKey, accountJwt); err != nil {
							log.Printf("[NATSServer] Failed to store account JWT in resolver: %v", err)
						} else {
							opts.AccountResolver = mr
							opts.SystemAccount = systemAccountPubKey
						}
					}

					// Ensure operator JWT is configured for trusted mode
					if nkeysAuth.operatorKP != nil {
						if opPub, err := nkeysAuth.operatorKP.PublicKey(); err == nil {
							operatorJWTPath := filepath.Join(cfg.AccountsJwtDir, "operator.jwt")
							
							// Always regenerate operator JWT
							opClaims := jwt.NewOperatorClaims(opPub)
							opClaims.Name = "LiteMsg Operator"
							opClaims.SystemAccount = systemAccountPubKey
							opClaims.StrictSigningKeyUsage = false
							operatorJWT, err := opClaims.Encode(nkeysAuth.operatorKP)
							if err != nil {
								log.Printf("[NATSServer] Failed to encode operator JWT: %v", err)
							} else if cfg.AccountsJwtDir != "" {
								if err := os.MkdirAll(cfg.AccountsJwtDir, 0700); err == nil {
									if writeErr := os.WriteFile(operatorJWTPath, []byte(operatorJWT), 0600); writeErr != nil && cfg.EnableNKeysLogging {
										log.Printf("[NATSServer] Warning: Unable to persist %s: %v", operatorJWTPath, writeErr)
									}
								}
							}
							
							// Use TrustedOperators with DECODED claims to ensure all fields (iss, etc.) are present
							if decodedOp, err := jwt.DecodeOperatorClaims(operatorJWT); err == nil {
								opts.TrustedOperators = []*jwt.OperatorClaims{decodedOp}
							} else {
								log.Printf("[NATSServer] Failed to decode generated operator JWT: %v", err)
								opts.TrustedOperators = []*jwt.OperatorClaims{opClaims}
							}
						}
					} else {
						// fallback: trust system account signer
						opts.TrustedKeys = append(opts.TrustedKeys, systemAccountPubKey)
					}

					if cfg.EnableNKeysLogging {
						log.Printf("[NATSServer] Configured system account: %s", systemAccountPubKey)
						log.Printf("[NATSServer] Configured system user: %s", systemUserPubKey)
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
		log.Printf("[NATSServer] Failed to create server: %v, opts: %+v", err, opts)
		return nil, fmt.Errorf("failed to create NATS server: %w, opts: %+v", err, opts)
	}


	// Configure explicit logger to stdout (only info+ by default)
	l := logger.NewStdLogger(true, true, true, true, true)
	ns.SetLogger(l, opts.Debug, opts.Trace)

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
