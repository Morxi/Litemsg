package nats

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/ioutil"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/pocketbase/pocketbase/core"
)

const (
	defaultHistorySize = 50
	maxHistorySize     = 500
)

// Message represents a chat message
type Message struct {
	ID        string    `json:"id"`
	Channel   string    `json:"channel"`
	Nickname  string    `json:"nickname"`
	Content   string    `json:"content"`
	Timestamp time.Time `json:"timestamp"`
	Type      string    `json:"type,omitempty"`      // "message", "update", "delete"
	ReplyTo   string    `json:"reply_to,omitempty"`  // Reply to message ID
	Pubkey    string    `json:"pubkey"`             // Ed25519 public key (hex encoded)
	SiteHost  string    `json:"site_host"`          // User's originating site
	Signature string    `json:"signature"`          // Ed25519 signature (hex encoded)
}

// ChannelEvent represents a channel-related system event
type ChannelEvent struct {
	Type      string    `json:"type"`        // "created", "updated", "deleted", "member_added", "member_removed"
	ChannelID string    `json:"channel_id"`  // Channel ID
	Channel   *Channel  `json:"channel,omitempty"` // Channel data (for created/updated events)
	UserID    string    `json:"user_id,omitempty"`    // User ID (for member events)
	CreatedAt time.Time `json:"createdAt"`
	CreatedBy string    `json:"createdBy,omitempty"`  // User who triggered the event
}

// Manager handles NATS connection
type Manager struct {
	nc                 *nats.Conn
	js                 nats.JetStreamContext
	mu                 sync.RWMutex
	subscriptions      map[string]*nats.Subscription
	channels           map[string]*Channel
	app                core.App // Add app reference for DB access
	kvManager          *KVManager
	tempChannelManager *TempChannelManager
	connected          bool
	url                string
	stopCh             chan struct{}
}

// Channel represents a chat channel
type Channel struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	CreatedAt   time.Time `json:"createdAt"`
}

func NewManager(app core.App) *Manager {
	return &Manager{
		subscriptions: make(map[string]*nats.Subscription),
		channels:      make(map[string]*Channel),
		app:           app,
		stopCh:        make(chan struct{}),
	}
}

func (nm *Manager) Connect(url string, credentialsFile string) error {
	nm.mu.Lock()
	defer nm.mu.Unlock()

	if nm.nc != nil {
		nm.nc.Close()
		nm.js = nil
	}

	// Build connection options
	opts := []nats.Option{}

	// Try to use NKeys authentication if available
	if credentialsFile != "" {
		// Check if it is a JWT file
		if strings.HasSuffix(credentialsFile, ".jwt") {
			// Assume corresponding seed file exists with .nk extension
			seedFile := strings.TrimSuffix(credentialsFile, ".jwt") + ".nk"
			// Verify seed file exists
			if _, err := ioutil.ReadFile(seedFile); err == nil {
				opts = append(opts, nats.UserCredentials(credentialsFile, seedFile))
				log.Printf("[Manager] Using User Credentials (JWT+Seed): %s, %s", credentialsFile, seedFile)
			} else {
				log.Printf("[Manager] Warning: JWT file found but seed file missing at %s", seedFile)
			}
		} else {
			// Check if it's an NKeys seed file (single line content)
			if seedData, err := ioutil.ReadFile(credentialsFile); err == nil {
				content := strings.TrimSpace(string(seedData))
				if content != "" && !strings.Contains(content, "-----BEGIN") {
					// This appears to be a seed file (single line, not a credential file)
					opt, err := nats.NkeyOptionFromSeed(credentialsFile)
					if err != nil {
						log.Printf("[Manager] Failed to create NKeys option from seed file %s: %v", credentialsFile, err)
						// For seed files, don't fall back to user credentials as it won't work
						return err
					} else {
						opts = append(opts, opt)
						log.Printf("[Manager] Using NKeys authentication from seed file: %s", credentialsFile)
					}
				} else {
					// Traditional credential file with JWT (e.g. .creds)
					opts = append(opts, nats.UserCredentials(credentialsFile))
					log.Printf("[Manager] Using credentials file: %s", credentialsFile)
				}
			} else {
				log.Printf("[Manager] Failed to read credentials file %s: %v", credentialsFile, err)
				return err
			}
		}
	}

	nc, err := nats.Connect(url, opts...)
	if err != nil {
		return err
	}

	js, err := nc.JetStream()
	if err != nil {
		nc.Close()
		return err
	}
	nm.nc = nc
	nm.js = js
	nm.url = url
	nm.connected = true

	// Initialize KV Manager
	nm.kvManager = NewKVManager(nc, js)
	if err := nm.kvManager.Initialize(); err != nil {
		log.Printf("[NATS Manager] Warning: Failed to initialize KV manager: %v", err)
	} else {
		log.Println("[NATS Manager] KV manager initialized")
	}

	// Initialize Temp Channel Manager
	nm.tempChannelManager = NewTempChannelManager(nc, js, nm.kvManager)
	if err := nm.tempChannelManager.Start(); err != nil {
		log.Printf("[NATS Manager] Warning: Failed to initialize temp channel manager: %v", err)
	} else {
		log.Println("[NATS Manager] Temp channel manager initialized")
	}

	// Load channels from database
	if nm.app != nil {
		nm.loadChannelsFromDB()
		nm.ensureChannelStreams()
	}

	return nil
}

func (nm *Manager) loadChannelsFromDB() {
	if nm.app == nil {
		log.Println("[NATS Manager] No app reference, skipping channel load")
		return
	}

	records, err := nm.app.FindRecordsByFilter("channels", "active = true", "", 0, 0)
	if err != nil {
		log.Printf("[NATS Manager] Failed to load channels from DB: %v", err)
		return
	}

	nm.channels = make(map[string]*Channel)
	for _, record := range records {
		channel := &Channel{
			ID:          record.Id,
			Name:        record.GetString("name"),
			Description: record.GetString("description"),
			CreatedAt:   record.GetDateTime("created").Time(),
		}
		nm.channels[channel.Name] = channel
	}

	log.Printf("[NATS Manager] Loaded %d channels from database", len(nm.channels))
}

func (nm *Manager) ensureChannelStreams() {
	if nm.js == nil {
		return
	}

	for _, channel := range nm.channels {
		if err := ensureStreamForChannelWithApp(nm.js, channel.ID, nm.app); err != nil {
			log.Printf("[NATS Manager] Failed to ensure stream for channel %s: %v", channel.ID, err)
		}
	}
}

// ReloadChannels reloads channels from database
func (nm *Manager) ReloadChannels() {
	nm.mu.Lock()
	defer nm.mu.Unlock()
	nm.loadChannelsFromDB()
	nm.ensureChannelStreams()
}

func (nm *Manager) Status() string {
	nm.mu.RLock()
	defer nm.mu.RUnlock()

	if nm.nc == nil {
		return "DISCONNECTED"
	}
	if nm.nc.IsClosed() {
		return "CLOSED"
	}
	if nm.nc.IsReconnecting() {
		return "RECONNECTING"
	}
	if nm.nc.IsConnected() {
		return "CONNECTED"
	}
	return "UNKNOWN"
}

func (nm *Manager) Publish(subject, data string) error {
	nm.mu.RLock()
	defer nm.mu.RUnlock()

	if nm.nc == nil || !nm.nc.IsConnected() {
		return nats.ErrConnectionClosed
	}
	return nm.nc.Publish(subject, []byte(data))
}

// PublishMessage publishes a chat message to a channel
func (nm *Manager) PublishMessage(msg Message) error {
	nm.mu.RLock()
	defer nm.mu.RUnlock()

	if nm.nc == nil || !nm.nc.IsConnected() {
		return nats.ErrConnectionClosed
	}

	data, err := json.Marshal(msg)
	if err != nil {
		return err
	}

	// Use new naming convention - determine subject based on channel type
	var subject string
	if strings.HasPrefix(msg.Channel, "conv_") || strings.HasPrefix(msg.Channel, "dm_") {
		subject = fmt.Sprintf("conversation.%s", msg.Channel)
	} else {
		subject = fmt.Sprintf("public-channel.%s", msg.Channel)
	}
	return nm.nc.Publish(subject, data)
}

// PublishChannelEvent publishes a channel-related system event
func (nm *Manager) PublishChannelEvent(event ChannelEvent) error {
	nm.mu.RLock()
	defer nm.mu.RUnlock()

	if nm.nc == nil || !nm.nc.IsConnected() {
		return nats.ErrConnectionClosed
	}

	data, err := json.Marshal(event)
	if err != nil {
		return err
	}

	// Use new naming convention for system channel events
	subject := "system.channel-events"
	return nm.nc.Publish(subject, data)
}

// Subscribe subscribes to a channel
func (nm *Manager) Subscribe(channel string, handler func(*Message)) error {
	nm.mu.Lock()
	defer nm.mu.Unlock()

	if nm.nc == nil || !nm.nc.IsConnected() {
		return nats.ErrConnectionClosed
	}

	// Use new naming convention - determine subject based on channel type
	var subject string
	if strings.HasPrefix(channel, "conv_") || strings.HasPrefix(channel, "dm_") {
		subject = fmt.Sprintf("conversation.%s", channel)
	} else {
		subject = fmt.Sprintf("public-channel.%s", channel)
	}

	// Unsubscribe existing subscription if any
	if sub, exists := nm.subscriptions[subject]; exists {
		sub.Unsubscribe()
	}

	sub, err := nm.nc.Subscribe(subject, func(m *nats.Msg) {
		var msg Message
		if err := json.Unmarshal(m.Data, &msg); err == nil {
			handler(&msg)
		}
	})

	if err != nil {
		return err
	}

	nm.subscriptions[subject] = sub
	return nil
}

// FetchHistory returns the latest messages for a channel from JetStream storage.
func (nm *Manager) FetchHistory(channel string, limit int) ([]Message, error) {
	nm.mu.RLock()
	js := nm.js
	nm.mu.RUnlock()

	if js == nil {
		return nil, errors.New("jetstream not configured")
	}

	if limit <= 0 {
		limit = defaultHistorySize
	}
	if limit > maxHistorySize {
		limit = maxHistorySize
	}

	if err := ensureStreamForChannel(js, channel); err != nil {
		return nil, err
	}

	streamName := channelStreamName(channel)
	subject := channelSubject(channel)
	lastMsg, err := js.GetLastMsg(streamName, subject)
	if err != nil {
		switch {
		case errors.Is(err, nats.ErrMsgNotFound),
			errors.Is(err, nats.ErrStreamNotFound):
			return []Message{}, nil
		default:
			return nil, err
		}
	}

	messages := make([]Message, 0, limit)
	seq := lastMsg.Sequence

	for seq >= 1 && len(messages) < limit {
		rawMsg, err := js.GetMsg(streamName, seq)
		if err != nil {
			if errors.Is(err, nats.ErrMsgNotFound) {
				if seq == 1 {
					break
				}
				seq--
				continue
			}
			return nil, err
		}

		if rawMsg.Subject == subject {
			var msg Message
			if err := json.Unmarshal(rawMsg.Data, &msg); err == nil {
				messages = append(messages, msg)
			}
		}

		if seq == 1 {
			break
		}
		seq--
	}

	// Reverse to chronological order
	for i, j := 0, len(messages)-1; i < j; i, j = i+1, j-1 {
		messages[i], messages[j] = messages[j], messages[i]
	}

	return messages, nil
}

// GetChannels returns all available channels
func (nm *Manager) GetChannels() []Channel {
	nm.mu.RLock()
	defer nm.mu.RUnlock()

	channels := make([]Channel, 0, len(nm.channels))
	for _, ch := range nm.channels {
		channels = append(channels, *ch)
	}
	return channels
}

// CreateChannel creates a new channel (deprecated, use API to create in DB)
func (nm *Manager) CreateChannel(name, description string) (*Channel, error) {
	nm.mu.Lock()
	defer nm.mu.Unlock()

	// Check if channel already exists
	for _, ch := range nm.channels {
		if ch.Name == name {
			return nil, fmt.Errorf("channel already exists")
		}
	}

	channel := &Channel{
		ID:          name, // Use name as ID for simplicity
		Name:        name,
		Description: description,
		CreatedAt:   time.Now(),
	}

	nm.channels[channel.ID] = channel
	return channel, nil
}

// GetConn returns the NATS connection
func (nm *Manager) GetConn() *nats.Conn {
	nm.mu.RLock()
	defer nm.mu.RUnlock()
	return nm.nc
}

// IsConnected returns whether NATS is connected
func (nm *Manager) IsConnected() bool {
	nm.mu.RLock()
	defer nm.mu.RUnlock()
	return nm.connected && nm.nc != nil && nm.nc.IsConnected()
}

// GetKVManager returns the KV manager instance
func (nm *Manager) GetKVManager() *KVManager {
	nm.mu.RLock()
	defer nm.mu.RUnlock()
	return nm.kvManager
}

// GetTempChannelManager returns the temp channel manager instance
func (nm *Manager) GetTempChannelManager() *TempChannelManager {
	nm.mu.RLock()
	defer nm.mu.RUnlock()
	return nm.tempChannelManager
}
