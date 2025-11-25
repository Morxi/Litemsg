package nats

import (
	"fmt"
	"time"

	"github.com/nats-io/nats-server/v2/logger"
	"github.com/nats-io/nats-server/v2/server"
)

type ServerConfig struct {
	Host            string
	Port            int
	HTTPPort        int
	WSPort          int
	EnableJetStream bool
	StoreDir        string
}

type Server struct {
	ns *server.Server
}

func NewServer(cfg ServerConfig) (*Server, error) {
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

	ns, err := server.NewServer(opts)
	if err != nil {
		return nil, err
	}

	// Configure explicit logger to stdout (only info+ by default)
	l := logger.NewStdLogger(false, false, true, true, true)
	ns.SetLogger(l, false, false)

	return &Server{ns: ns}, nil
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
}

func (s *Server) ClientURL() string {
	return s.ns.ClientURL()
}

func (s *Server) EnableJetStream(cfg ServerConfig) error {
	return nil
}
