package nats

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
)

// TempChannelManager manages temporary NATS channels for users
type TempChannelManager struct {
	nc         *nats.Conn
	js         nats.JetStreamContext
	kvManager  *KVManager
	channels   map[string]*TempChannel // In-memory cache
	mu         sync.RWMutex
	connected  bool
	cleanupDone chan struct{}
}

// TempChannel represents a temporary user channel
type TempChannel struct {
	ID          string            `json:"id"`
	OwnerID     string            `json:"owner_id"`
	Name        string            `json:"name"`
	Description string            `json:"description,omitempty"`
	Subject     string            `json:"subject"`
	StreamName  string            `json:"stream_name"`
	IsActive    bool              `json:"is_active"`
	CreatedAt   time.Time         `json:"created_at"`
	ExpiresAt   time.Time         `json:"expires_at"`
	LastActive  time.Time         `json:"last_active"`
	Config      TempChannelConfig `json:"config"`
}

// TempChannelConfig holds configuration for temporary channels
type TempChannelConfig struct {
	MaxAge      time.Duration `json:"max_age"`
	MaxMessages int64         `json:"max_messages"`
	MaxConsumers int          `json:"max_consumers"`
	Replicas    int           `json:"replicas"`
	Storage     string        `json:"storage"` // "file", "memory"
}

// TempChannelMessage represents a message in a temporary channel
type TempChannelMessage struct {
	ID        string    `json:"id"`
	ChannelID string    `json:"channel_id"`
	Content   string    `json:"content"`
	Type      string    `json:"type"` // "text", "image", "file", "system"
	Pubkey    string    `json:"pubkey"`
	Nickname  string    `json:"nickname"`
	Timestamp time.Time `json:"timestamp"`
	Metadata  map[string]interface{} `json:"metadata,omitempty"`
}

// NewTempChannelManager creates a new temporary channel manager
func NewTempChannelManager(nc *nats.Conn, js nats.JetStreamContext, kvManager *KVManager) *TempChannelManager {
	return &TempChannelManager{
		nc:         nc,
		js:         js,
		kvManager:  kvManager,
		channels:   make(map[string]*TempChannel),
		connected:  nc != nil && js != nil,
		cleanupDone: make(chan struct{}),
	}
}

// Start initializes the temporary channel manager
func (tcm *TempChannelManager) Start() error {
	tcm.mu.Lock()
	defer tcm.mu.Unlock()

	if !tcm.connected {
		return fmt.Errorf("NATS not connected")
	}

	// Load existing channels from KV
	if err := tcm.loadExistingChannels(); err != nil {
		log.Printf("[TempChannelManager] Warning: Failed to load existing channels: %v", err)
	}

	// Start cleanup routine
	go tcm.cleanupRoutine()

	log.Printf("[TempChannelManager] Started with %d active channels", len(tcm.channels))
	return nil
}

// Stop stops the temporary channel manager
func (tcm *TempChannelManager) Stop() {
	close(tcm.cleanupDone)

	tcm.mu.Lock()
	defer tcm.mu.Unlock()

	// Deactivate all channels
	for _, channel := range tcm.channels {
		tcm.deactivateChannelUnsafe(channel.ID)
	}

	log.Println("[TempChannelManager] Stopped")
}

// CreateTempChannel creates a new temporary channel for a user
func (tcm *TempChannelManager) CreateTempChannel(ownerID, name, description string, config TempChannelConfig) (*TempChannel, error) {
	tcm.mu.Lock()
	defer tcm.mu.Unlock()

	// Validate user has maximum channels limit (default: 3 per user)
	activeCount := tcm.countActiveChannelsForUserUnsafe(ownerID)
	if activeCount >= 3 {
		return nil, fmt.Errorf("maximum temporary channels (3) reached for user %s", ownerID)
	}

	// Generate unique channel ID
	channelID, err := tcm.generateChannelID()
	if err != nil {
		return nil, fmt.Errorf("failed to generate channel ID: %w", err)
	}

	// Set default configuration if not provided
	if config.MaxAge == 0 {
		config.MaxAge = 24 * time.Hour // Default 24 hours
	}
	if config.MaxMessages == 0 {
		config.MaxMessages = 1000 // Default 1000 messages
	}
	if config.MaxConsumers == 0 {
		config.MaxConsumers = 10 // Default 10 consumers
	}
	if config.Replicas == 0 {
		config.Replicas = 1 // Default 1 replica
	}
	if config.Storage == "" {
		config.Storage = "file" // Default file storage
	}

	// Create channel record
	subject := fmt.Sprintf("temp.%s.%s", ownerID, channelID)
	streamName := fmt.Sprintf("TEMP_%s", channelID)

	channel := &TempChannel{
		ID:          channelID,
		OwnerID:     ownerID,
		Name:        name,
		Description: description,
		Subject:     subject,
		StreamName:  streamName,
		IsActive:    true,
		CreatedAt:   time.Now(),
		ExpiresAt:   time.Now().Add(config.MaxAge),
		LastActive:  time.Now(),
		Config:      config,
	}

	// Create NATS stream for the channel
	if err := tcm.createStreamForChannel(channel); err != nil {
		return nil, fmt.Errorf("failed to create stream for channel %s: %w", channelID, err)
	}

	// Store in KV
	channelData := ChannelData{
		ChannelID:    channel.ID,
		OwnerID:      channel.OwnerID,
		ChannelType:  "temp",
		IsActive:     channel.IsActive,
		CreatedAt:    channel.CreatedAt,
		ExpiresAt:    channel.ExpiresAt,
		Participants: []string{ownerID},
	}
	if err := tcm.kvManager.StoreChannel(channelData); err != nil {
		log.Printf("[TempChannelManager] Warning: Failed to store channel %s in KV: %v", channelID, err)
	}

	// Create user-channel mapping
	mapping := UserChannelMapping{
		UserID:      ownerID,
		ChannelID:   channel.ID,
		ChannelName: channel.Name,
		AccessType:  "owner",
		JoinedAt:    time.Now(),
		LastActive:  time.Now(),
	}
	if err := tcm.kvManager.MapUserToChannel(mapping); err != nil {
		log.Printf("[TempChannelManager] Warning: Failed to create user-channel mapping: %v", err)
	}

	// Cache in memory
	tcm.channels[channelID] = channel

	log.Printf("[TempChannelManager] Created temporary channel %s for user %s (subject: %s)", channelID, ownerID, subject)
	return channel, nil
}

// GetTempChannel retrieves a temporary channel by ID
func (tcm *TempChannelManager) GetTempChannel(channelID string) (*TempChannel, error) {
	tcm.mu.RLock()
	defer tcm.mu.RUnlock()

	// Check cache first
	if channel, exists := tcm.channels[channelID]; exists {
		if channel.IsActive && time.Now().Before(channel.ExpiresAt) {
			return channel, nil
		}
		// Channel expired, remove from cache
		delete(tcm.channels, channelID)
	}

	// Fallback to KV lookup
	channelData, err := tcm.kvManager.GetChannel(channelID)
	if err != nil {
		return nil, fmt.Errorf("channel not found: %w", err)
	}

	if channelData.ChannelType != "temp" {
		return nil, fmt.Errorf("channel %s is not a temporary channel", channelID)
	}

	// Convert to TempChannel
	channel := &TempChannel{
		ID:          channelData.ChannelID,
		OwnerID:     channelData.OwnerID,
		IsActive:    channelData.IsActive,
		CreatedAt:   channelData.CreatedAt,
		ExpiresAt:   channelData.ExpiresAt,
		LastActive:  time.Now(),
	}

	// Add to cache if still valid
	if channel.IsActive && time.Now().Before(channel.ExpiresAt) {
		tcm.channels[channelID] = channel
	}

	return channel, nil
}

// GetTempChannelsByUser retrieves all active temporary channels for a user
func (tcm *TempChannelManager) GetTempChannelsByUser(userID string) ([]*TempChannel, error) {
	tcm.mu.RLock()
	defer tcm.mu.RUnlock()

	var channels []*TempChannel
	now := time.Now()

	// Check cache first
	for _, channel := range tcm.channels {
		if channel.OwnerID == userID && channel.IsActive && now.Before(channel.ExpiresAt) {
			channels = append(channels, channel)
		}
	}

	// Also check KV for any missing channels
	mappings, err := tcm.kvManager.GetUserChannels(userID)
	if err != nil {
		log.Printf("[TempChannelManager] Warning: Failed to get user channels from KV: %v", err)
		return channels, nil
	}

	for _, mapping := range mappings {
		if mapping.AccessType == "owner" {
			channelData, err := tcm.kvManager.GetChannel(mapping.ChannelID)
			if err != nil {
				continue
			}

			if channelData.ChannelType == "temp" && channelData.IsActive && now.Before(channelData.ExpiresAt) {
				// Check if already in cache
				found := false
				for _, ch := range channels {
					if ch.ID == channelData.ChannelID {
						found = true
						break
					}
				}

				if !found {
					channel := &TempChannel{
						ID:          channelData.ChannelID,
						OwnerID:     channelData.OwnerID,
						IsActive:    channelData.IsActive,
						CreatedAt:   channelData.CreatedAt,
						ExpiresAt:   channelData.ExpiresAt,
						LastActive:  time.Now(),
					}
					channels = append(channels, channel)
					tcm.channels[channel.ID] = channel // Add to cache
				}
			}
		}
	}

	return channels, nil
}

// DeleteTempChannel deactivates and removes a temporary channel
func (tcm *TempChannelManager) DeleteTempChannel(channelID, userID string) error {
	tcm.mu.Lock()
	defer tcm.mu.Unlock()

	channel, exists := tcm.channels[channelID]
	if !exists {
		// Try to load from KV
		channelData, err := tcm.kvManager.GetChannel(channelID)
		if err != nil {
			return fmt.Errorf("channel not found: %w", err)
		}

		if channelData.OwnerID != userID {
			return fmt.Errorf("user %s is not the owner of channel %s", userID, channelID)
		}

		if channelData.ChannelType != "temp" {
			return fmt.Errorf("channel %s is not a temporary channel", channelID)
		}

		channel = &TempChannel{
			ID:        channelData.ChannelID,
			OwnerID:   channelData.OwnerID,
			IsActive:  channelData.IsActive,
			CreatedAt: channelData.CreatedAt,
			ExpiresAt: channelData.ExpiresAt,
		}
	}

	if channel.OwnerID != userID {
		return fmt.Errorf("user %s is not the owner of channel %s", userID, channelID)
	}

	return tcm.deactivateChannelUnsafe(channelID)
}

// SendMessage sends a message to a temporary channel
func (tcm *TempChannelManager) SendMessage(channelID, userID, content, msgType, pubkey, nickname string, metadata map[string]interface{}) error {
	tcm.mu.RLock()
	defer tcm.mu.RUnlock()

	channel, exists := tcm.channels[channelID]
	if !exists {
		return fmt.Errorf("channel %s not found", channelID)
	}

	if !channel.IsActive || time.Now().After(channel.ExpiresAt) {
		return fmt.Errorf("channel %s is not active", channelID)
	}

	// Verify user has access
	if channel.OwnerID != userID {
		hasAccess, err := tcm.verifyChannelAccessUnsafe(channelID, userID)
		if err != nil || !hasAccess {
			return fmt.Errorf("user %s does not have access to channel %s", userID, channelID)
		}
	}

	// Create message
	message := TempChannelMessage{
		ID:        tcm.generateMessageID(),
		ChannelID: channelID,
		Content:   content,
		Type:      msgType,
		Pubkey:    pubkey,
		Nickname:  nickname,
		Timestamp: time.Now(),
		Metadata:  metadata,
	}

	// Publish to NATS
	return tcm.publishMessage(channel.Subject, message)
}

// SubscribeToChannel subscribes to a temporary channel
func (tcm *TempChannelManager) SubscribeToChannel(channelID, userID string, handler func(TempChannelMessage)) error {
	tcm.mu.RLock()
	defer tcm.mu.RUnlock()

	channel, exists := tcm.channels[channelID]
	if !exists {
		return fmt.Errorf("channel %s not found", channelID)
	}

	if !channel.IsActive || time.Now().After(channel.ExpiresAt) {
		return fmt.Errorf("channel %s is not active", channelID)
	}

	// Verify user has access
	if channel.OwnerID != userID {
		hasAccess, err := tcm.verifyChannelAccessUnsafe(channelID, userID)
		if err != nil || !hasAccess {
			return fmt.Errorf("user %s does not have access to channel %s", userID, channelID)
		}
	}

	// Subscribe to the channel subject
	_, err := tcm.nc.Subscribe(channel.Subject, func(msg *nats.Msg) {
		var message TempChannelMessage
		if err := json.Unmarshal(msg.Data, &message); err != nil {
			log.Printf("[TempChannelManager] Failed to unmarshal message from %s: %v", msg.Subject, err)
			return
		}

		handler(message)
	})

	if err != nil {
		return fmt.Errorf("failed to subscribe to channel %s: %w", channelID, err)
	}

	log.Printf("[TempChannelManager] Subscribed user %s to channel %s", userID, channelID)
	return nil
}

// Private helper methods

func (tcm *TempChannelManager) generateChannelID() (string, error) {
	bytes := make([]byte, 8)
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	return "temp_" + hex.EncodeToString(bytes), nil
}

func (tcm *TempChannelManager) generateMessageID() string {
	return fmt.Sprintf("msg_%d", time.Now().UnixNano())
}

func (tcm *TempChannelManager) createStreamForChannel(channel *TempChannel) error {
	if tcm.js == nil {
		return fmt.Errorf("jetstream context not initialized")
	}

	storage := nats.FileStorage
	if channel.Config.Storage == "memory" {
		storage = nats.MemoryStorage
	}

	_, err := tcm.js.AddStream(&nats.StreamConfig{
		Name:              channel.StreamName,
		Subjects:          []string{channel.Subject},
		Retention:         nats.LimitsPolicy,
		MaxMsgsPerSubject: channel.Config.MaxMessages,
		Discard:           nats.DiscardOld,
		Storage:           storage,
		MaxAge:            channel.Config.MaxAge,
		Replicas:          channel.Config.Replicas,
	})

	return err
}

func (tcm *TempChannelManager) countActiveChannelsForUserUnsafe(userID string) int {
	count := 0
	now := time.Now()
	for _, channel := range tcm.channels {
		if channel.OwnerID == userID && channel.IsActive && now.Before(channel.ExpiresAt) {
			count++
		}
	}
	return count
}

func (tcm *TempChannelManager) deactivateChannelUnsafe(channelID string) error {
	channel, exists := tcm.channels[channelID]
	if !exists {
		return fmt.Errorf("channel %s not found", channelID)
	}

	// Mark as inactive
	channel.IsActive = false

	// Update in KV
	channelData := ChannelData{
		ChannelID:    channel.ID,
		OwnerID:      channel.OwnerID,
		ChannelType:  "temp",
		IsActive:     false,
		CreatedAt:    channel.CreatedAt,
		ExpiresAt:    channel.ExpiresAt,
		Participants: []string{},
	}
	if err := tcm.kvManager.StoreChannel(channelData); err != nil {
		log.Printf("[TempChannelManager] Warning: Failed to update channel status in KV: %v", err)
	}

	// Remove user-channel mapping
	if err := tcm.kvManager.RemoveUserFromChannel(channel.OwnerID, channel.ID); err != nil {
		log.Printf("[TempChannelManager] Warning: Failed to remove user-channel mapping: %v", err)
	}

	// Delete NATS stream
	if tcm.js != nil {
		if err := tcm.js.DeleteStream(channel.StreamName); err != nil {
			log.Printf("[TempChannelManager] Warning: Failed to delete stream %s: %v", channel.StreamName, err)
		}
	}

	// Remove from cache
	delete(tcm.channels, channelID)

	log.Printf("[TempChannelManager] Deactivated temporary channel %s", channelID)
	return nil
}

func (tcm *TempChannelManager) verifyChannelAccessUnsafe(channelID, userID string) (bool, error) {
	mappings, err := tcm.kvManager.GetUserChannels(userID)
	if err != nil {
		return false, err
	}

	for _, mapping := range mappings {
		if mapping.ChannelID == channelID {
			return true, nil
		}
	}

	return false, nil
}

func (tcm *TempChannelManager) publishMessage(subject string, message TempChannelMessage) error {
	if tcm.nc == nil {
		return fmt.Errorf("NATS connection not available")
	}

	data, err := json.Marshal(message)
	if err != nil {
		return fmt.Errorf("failed to marshal message: %w", err)
	}

	err = tcm.nc.Publish(subject, data)
	if err != nil {
		return fmt.Errorf("failed to publish message to %s: %w", subject, err)
	}

	return nil
}

func (tcm *TempChannelManager) loadExistingChannels() error {
	// This would load channels from KV store
	// For now, we'll start with an empty cache
	return nil
}

func (tcm *TempChannelManager) cleanupRoutine() {
	ticker := time.NewTicker(1 * time.Hour)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			tcm.cleanupExpiredChannels()
		case <-tcm.cleanupDone:
			return
		}
	}
}

func (tcm *TempChannelManager) cleanupExpiredChannels() {
	tcm.mu.Lock()
	defer tcm.mu.Unlock()

	now := time.Now()
	var expiredCount int

	for channelID, channel := range tcm.channels {
		if now.After(channel.ExpiresAt) {
			tcm.deactivateChannelUnsafe(channelID)
			expiredCount++
		}
	}

	if expiredCount > 0 {
		log.Printf("[TempChannelManager] Cleaned up %d expired channels", expiredCount)
	}

	// Also cleanup from KV
	if err := tcm.kvManager.CleanupExpiredChannels(); err != nil {
		log.Printf("[TempChannelManager] Warning: Failed to cleanup expired channels from KV: %v", err)
	}
}