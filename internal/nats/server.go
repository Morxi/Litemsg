package nats

import (
	"fmt"
	"log"
	"time"

	"github.com/nats-io/nats-server/v2/logger"
	"github.com/nats-io/nats-server/v2/server"
)

type ServerConfig struct {
	Host                        string
	Port                        int
	HTTPPort                    int
	WSPort                      int
	EnableJetStream             bool
	StoreDir                    string
	EnableNKeysAuth             bool
	OperatorKeyFile             string
	SystemAccountKeyFile        string
	SystemUserKeyFile           string
	AccountsJwtDir              string
	NkeysDir                    string
	AllowOperatorAccountUpdate  bool
	AutoResolveNKeys            bool
	GenerateDefaultKeys         bool
	NkeysAuthTimeout            int
	AllowAnonymous              bool
	AuthJwtFile                 string
	EnableAuthz                 bool
	DefaultUserPermissions      string
	EnableNKeysLogging          bool
	LogAuthFailures             bool
	LogAuthSuccess              bool
}

type Server struct {
	ns      *server.Server
	nkeysAuth *NKeysAuth
}

func NewServer(cfg ServerConfig) (*Server, error) {
	var nkeysAuth *NKeysAuth

	// Setup NKeys authentication if enabled
	if cfg.EnableNKeysAuth {
		var err error
		nkeysAuth, err = NewNKeysAuth(cfg)
		if err != nil {
			return nil, fmt.Errorf("failed to initialize NKeys authentication: %w", err)
		}

		if cfg.EnableNKeysLogging {
			log.Printf("[NATSServer] NKeys authentication enabled")
		}
	}

	opts := &server.Options{
		Host:      cfg.Host,
		Port:      cfg.Port,
		HTTPPort:  cfg.HTTPPort,
		NoLog:     false,
		NoSigs:    true, // Embedded server should not handle signals
		JetStream: cfg.EnableJetStream,
		Debug:     false, // Keep debug enabled for now
		Trace:     false, // Enable trace to see protocol details if needed
		StoreDir:  cfg.StoreDir,
		Websocket: server.WebsocketOpts{
			Host:             "0.0.0.0",
			Port:             cfg.WSPort,
			HandshakeTimeout: 10 * time.Second,
			NoTLS:            true,
		},
	}

	if cfg.EnableNKeysLogging && nkeysAuth != nil {
		log.Printf("[NATSServer] NKeys authentication configured")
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
	}, nil
}

func (s *Server) Start() error {
	// Check if port is already in use (basic check)
	// NATS will fail internally, but the error is swallowed in the goroutine usually.
	// The SetLogger above should help reveal why.

	go s.ns.Start()

	// Wait for accept loop to be ready
	if !s.ns.ReadyForConnections(5 * time.Second) {
		// Try to get any startup error from the server if possible,
		// or just return generic failure.
		return fmt.Errorf("nats server failed to start (check logs for port conflicts or storage issues)")
	}

	return nil
}

func (s *Server) Shutdown() {
	if s.ns != nil {
		s.ns.Shutdown()
	}
	if s.nkeysAuth != nil {
		s.nkeysAuth.Cleanup()
	}
}

func (s *Server) ClientURL() string {
	return s.ns.ClientURL()
}

func (s *Server) EnableJetStream(cfg ServerConfig) error {
	return nil
}

// GetNKeysAuth returns the NKeys authentication manager
func (s *Server) GetNKeysAuth() *NKeysAuth {
	return s.nkeysAuth
}

// IsNKeysAuthEnabled returns whether NKeys authentication is enabled
func (s *Server) IsNKeysAuthEnabled() bool {
	return s.nkeysAuth != nil && s.nkeysAuth.IsEnabled()
}

// GetSystemCredentials returns system credentials for internal connections
func (s *Server) GetSystemCredentials() (string, error) {
	if s.nkeysAuth != nil {
		return s.nkeysAuth.GetSystemCredentials()
	}
	return "", nil
}
