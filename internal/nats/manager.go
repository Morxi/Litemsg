package nats

import (
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/pocketbase/pocketbase/core"
)

// Message represents a NATS message structure
type Message struct {
	ID        string    `json:"id"`
	Channel   string    `json:"channel"`
	Nickname  string    `json:"nickname"`
	Content   string    `json:"content"`
	Timestamp time.Time `json:"timestamp"`
	Pubkey    string    `json:"pubkey"`
	SiteHost  string    `json:"site_host,omitempty"`
	Signature string    `json:"signature,omitempty"`
	Type      string    `json:"type,omitempty"` // "text", "image", "file", "system", "notification"
	ReplyTo   string    `json:"reply_to,omitempty"`
	Edited    bool      `json:"edited,omitempty"`
}

// Manager handles high-level NATS operations including session management and message publishing
type Manager struct {
	app          core.App
	nc           *nats.Conn
	js           nats.JetStreamContext
	url          string
	connected    bool
	reconnecting bool
	mu           sync.RWMutex
	connMu       sync.Mutex
	stopCh       chan struct{}
}

// NewManager creates a new NATS manager
func NewManager(app core.App, url string) *Manager {
	return &Manager{
		app:    app,
		url:    url,
		stopCh: make(chan struct{}),
	}
}

// Connect establishes connection to NATS server
func (m *Manager) Connect() error {
	m.connMu.Lock()
	defer m.connMu.Unlock()

	if m.connected {
		return nil
	}

	log.Printf("[NATS Manager] Connecting to %s", m.url)

	nc, err := nats.Connect(m.url,
		nats.ReconnectWait(2*time.Second),
		nats.MaxReconnects(-1),
		nats.DisconnectErrHandler(func(nc *nats.Conn, err error) {
			m.mu.Lock()
			m.connected = false
			m.mu.Unlock()

			if err != nil {
				log.Printf("[NATS Manager] Disconnected: %v", err)
			}
		}),
		nats.ReconnectHandler(func(nc *nats.Conn) {
			m.mu.Lock()
			m.connected = true
			m.mu.Unlock()

			log.Printf("[NATS Manager] Reconnected to %s", nc.ConnectedUrl())
		}),
		nats.ConnectHandler(func(nc *nats.Conn) {
			m.mu.Lock()
			m.connected = true
			m.mu.Unlock()

			log.Printf("[NATS Manager] Connected to %s", nc.ConnectedUrl())
		}),
	)
	if err != nil {
		return fmt.Errorf("failed to connect to NATS: %w", err)
	}

	js, err := nc.JetStream()
	if err != nil {
		nc.Close()
		return fmt.Errorf("failed to get JetStream context: %w", err)
	}

	m.nc = nc
	m.js = js
	m.connected = true

	// Start connection monitor
	go m.connectionMonitor()

	log.Println("[NATS Manager] Successfully connected with JetStream")
	return nil
}

// Disconnect closes the NATS connection
func (m *Manager) Disconnect() error {
	m.connMu.Lock()
	defer m.connMu.Unlock()

	close(m.stopCh)

	if m.nc != nil {
		m.nc.Close()
		m.nc = nil
	}

	m.mu.Lock()
	m.connected = false
	m.js = nil
	m.mu.Unlock()

	log.Println("[NATS Manager] Disconnected")
	return nil
}

// IsConnected returns whether the manager is connected to NATS
func (m *Manager) IsConnected() bool {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.connected
}

// PublishMessage publishes a message to the specified channel
func (m *Manager) PublishMessage(msg Message) error {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if !m.connected || m.js == nil {
		return fmt.Errorf("not connected to NATS")
	}

	// Serialize message
	data, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("failed to serialize message: %w", err)
	}

	// Determine stream and subject based on channel type
	var subject string
	if isSessionChannel(msg.Channel) {
		// Session-specific channel (e.g., saved.userid.sessionid)
		subject = msg.Channel
	} else {
		// Regular channel message
		subject = fmt.Sprintf("channels.%s", msg.Channel)
	}

	// Publish to JetStream
	_, err = m.js.Publish(subject, data)
	if err != nil {
		return fmt.Errorf("failed to publish message to %s: %w", subject, err)
	}

	log.Printf("[NATS Manager] Published message to %s (type: %s)", subject, msg.Type)
	return nil
}

// CreateSessionStream creates a JetStream stream for a user session
func (m *Manager) CreateSessionStream(sessionID, userID string) error {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if !m.connected || m.js == nil {
		return fmt.Errorf("not connected to NATS")
	}

	streamName := fmt.Sprintf("SESSION_%s", sessionID)
	channelPattern := fmt.Sprintf("saved.%s.%s", userID, sessionID)

	// Configure stream for session messages
	cfg := &nats.StreamConfig{
		Name:        streamName,
		Subjects:    []string{channelPattern},
		Description: fmt.Sprintf("Saved messages stream for user %s session %s", userID, sessionID),
		Retention:   nats.WorkQueuePolicy, // Messages are removed after ack
		MaxAge:      24 * time.Hour,       // Keep messages for 24 hours
		Storage:     nats.FileStorage,
		Replicas:    1,
	}

	// Add or update stream
	info, err := m.js.AddOrUpdateStream(cfg)
	if err != nil {
		return fmt.Errorf("failed to create session stream %s: %w", streamName, err)
	}

	log.Printf("[NATS Manager] Created session stream %s for user %s", streamName, userID)
	log.Printf("[NATS Manager] Stream config - Subjects: %v, MaxAge: %v", info.Config.Subjects, info.Config.MaxAge)
	return nil
}

// CloseStream closes and removes a JetStream stream
func (m *Manager) CloseStream(streamName string) error {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if !m.connected || m.js == nil {
		return fmt.Errorf("not connected to NATS")
	}

	err := m.js.DeleteStream(streamName)
	if err != nil {
		return fmt.Errorf("failed to delete stream %s: %w", streamName, err)
	}

	log.Printf("[NATS Manager] Deleted stream %s", streamName)
	return nil
}

// SubscribeToSession subscribes to a user's session channel
func (m *Manager) SubscribeToSession(userID, sessionID string, handler func(Message)) error {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if !m.connected || m.js == nil {
		return fmt.Errorf("not connected to NATS")
	}

	subject := fmt.Sprintf("saved.%s.%s", userID, sessionID)
	consumer := fmt.Sprintf("session_%s_consumer", sessionID)

	// Create durable consumer
	_, err := m.js.AddConsumer(fmt.Sprintf("SESSION_%s", sessionID), &nats.ConsumerConfig{
		Durable:   consumer,
		AckPolicy: nats.AckExplicitPolicy,
		AckWait:   30 * time.Second,
	})
	if err != nil {
		return fmt.Errorf("failed to create consumer for session %s: %w", sessionID, err)
	}

	// Subscribe to messages
	_, err = m.js.Subscribe(subject, func(msg *nats.Msg) {
		var message Message
		if err := json.Unmarshal(msg.Data, &message); err != nil {
			log.Printf("[NATS Manager] Failed to unmarshal message from %s: %v", msg.Subject, err)
			msg.Ack()
			return
		}

		// Call handler
		handler(message)

		// Acknowledge message
		if err := msg.Ack(); err != nil {
			log.Printf("[NATS Manager] Failed to ack message from %s: %v", msg.Subject, err)
		}
	}, nats.Durable(consumer))

	if err != nil {
		return fmt.Errorf("failed to subscribe to session channel %s: %w", subject, err)
	}

	log.Printf("[NATS Manager] Subscribed to session channel %s", subject)
	return nil
}

// SendSystemNotification sends a system notification to a user
func (m *Manager) SendSystemNotification(userID, sessionID, content, notificationType string) error {
	notificationMsg := Message{
		ID:        generateMessageID(),
		Channel:   fmt.Sprintf("notifications.%s.%s", userID, sessionID),
		Content:   content,
		Type:      "notification",
		Timestamp: time.Now(),
		Nickname:  "System",
	}

	if notificationType != "" {
		notificationMsg.Type = notificationType
	}

	return m.PublishMessage(notificationMsg)
}

// GetStreamInfo retrieves information about a stream
func (m *Manager) GetStreamInfo(streamName string) (*nats.StreamInfo, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if !m.connected || m.js == nil {
		return nil, fmt.Errorf("not connected to NATS")
	}

	info, err := m.js.StreamInfo(streamName)
	if err != nil {
		return nil, fmt.Errorf("failed to get stream info for %s: %w", streamName, err)
	}

	return info, nil
}

// ListStreams lists all active streams matching a pattern
func (m *Manager) ListStreams(pattern string) ([]*nats.StreamInfo, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	if !m.connected || m.js == nil {
		return nil, fmt.Errorf("not connected to NATS")
	}

	streamInfos, err := m.js.ListStreams()
	if err != nil {
		return nil, fmt.Errorf("failed to list streams: %w", err)
	}

	var result []*nats.StreamInfo
	for _, info := range streamInfos {
		if pattern == "" || matchPattern(info.Config.Name, pattern) {
			result = append(result, info)
		}
	}

	return result, nil
}

// Private helper methods

func (m *Manager) connectionMonitor() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			m.checkConnection()
		case <-m.stopCh:
			return
		}
	}
}

func (m *Manager) checkConnection() {
	m.mu.RLock()
	connected := m.connected
	nc := m.nc
	m.mu.RUnlock()

	if !connected || nc == nil {
		return
	}

	// Check connection status
	if nc.Status() != nats.CONNECTED {
		log.Printf("[NATS Manager] Connection status check: %s", nc.Status().String())
	}
}

func isSessionChannel(channel string) bool {
	// Session channels follow pattern: saved.{userID}.{sessionID}
	return len(channel) > 6 && channel[:6] == "saved."
}

func matchPattern(name, pattern string) bool {
	if pattern == "" {
		return true
	}

	// Simple wildcard matching (could be enhanced)
	return name == pattern || (len(pattern) > 0 && pattern[len(pattern)-1] == '*' &&
		len(name) >= len(pattern)-1 && name[:len(pattern)-1] == pattern[:len(pattern)-1])
}

func generateMessageID() string {
	return fmt.Sprintf("msg_%d", time.Now().UnixNano())
}