package nats

import (
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
)

// KVManager manages NATS Key-Value stores for session and channel management
type KVManager struct {
	nc             *nats.Conn
	js             nats.JetStreamContext
	sessionStore   nats.KeyValue
	channelStore   nats.KeyValue
	userChannelMap nats.KeyValue
	mu             sync.RWMutex
	connected      bool
}

// SessionData represents session information stored in KV
type SessionData struct {
	SessionID   string    `json:"session_id"`
	UserID      string    `json:"user_id"`
	Pubkey      string    `json:"pubkey"`
	NATSChannel string    `json:"nats_channel"`
	IsActive    bool      `json:"is_active"`
	CreatedAt   time.Time `json:"created_at"`
	ExpiresAt   time.Time `json:"expires_at"`
	LastActive  time.Time `json:"last_active"`
	UserAgent   string    `json:"user_agent"`
	IPAddress   string    `json:"ip_address"`
}

// ChannelData represents channel information stored in KV
type ChannelData struct {
	ChannelID    string    `json:"channel_id"`
	OwnerID      string    `json:"owner_id"`
	ChannelType  string    `json:"channel_type"` // "temp", "private", "group"
	IsActive     bool      `json:"is_active"`
	CreatedAt    time.Time `json:"created_at"`
	ExpiresAt    time.Time `json:"expires_at"`
	Participants []string  `json:"participants,omitempty"`
}

// UserChannelMapping represents user-channel relationship
type UserChannelMapping struct {
	UserID      string    `json:"user_id"`
	ChannelID   string    `json:"channel_id"`
	ChannelName string    `json:"channel_name"`
	AccessType  string    `json:"access_type"` // "owner", "participant", "readonly"
	JoinedAt    time.Time `json:"joined_at"`
	LastActive  time.Time `json:"last_active"`
}

// NewKVManager creates a new KV manager
func NewKVManager(nc *nats.Conn, js nats.JetStreamContext) *KVManager {
	return &KVManager{
		nc:        nc,
		js:        js,
		connected: nc != nil && js != nil,
	}
}

// Initialize initializes the KV stores
func (kvm *KVManager) Initialize() error {
	kvm.mu.Lock()
	defer kvm.mu.Unlock()

	if !kvm.connected {
		return fmt.Errorf("NATS not connected")
	}

	// Create KV store for sessions
	sessionStore, err := kvm.js.CreateKeyValue(&nats.KeyValueConfig{
		Bucket:       "USER_SESSIONS",
		Description:  "User session management with NATS channels",
		MaxValueSize: 4096,
		TTL:          24 * time.Hour,
		Storage:      nats.FileStorage,
		Replicas:     1,
	})
	if err != nil {
		return fmt.Errorf("failed to create session KV store: %w", err)
	}
	kvm.sessionStore = sessionStore

	// Create KV store for temporary channels
	channelStore, err := kvm.js.CreateKeyValue(&nats.KeyValueConfig{
		Bucket:       "TEMP_CHANNELS",
		Description:  "Temporary channel management",
		MaxValueSize: 4096,
		TTL:          24 * time.Hour,
		Storage:      nats.FileStorage,
		Replicas:     1,
	})
	if err != nil {
		return fmt.Errorf("failed to create channel KV store: %w", err)
	}
	kvm.channelStore = channelStore

	// Create KV store for user-channel mappings
	userChannelMap, err := kvm.js.CreateKeyValue(&nats.KeyValueConfig{
		Bucket:       "USER_CHANNEL_MAP",
		Description:  "User to channel mapping for access control",
		MaxValueSize: 2048,
		TTL:          7 * 24 * time.Hour, // 7 days
		Storage:      nats.FileStorage,
		Replicas:     1,
	})
	if err != nil {
		return fmt.Errorf("failed to create user-channel map KV store: %w", err)
	}
	kvm.userChannelMap = userChannelMap

	log.Println("[KVManager] Initialized KV stores: USER_SESSIONS, TEMP_CHANNELS, USER_CHANNEL_MAP")
	return nil
}

// Session operations

// StoreSession stores session data in KV
func (kvm *KVManager) StoreSession(session SessionData) error {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.sessionStore == nil {
		return fmt.Errorf("session store not initialized")
	}

	data, err := json.Marshal(session)
	if err != nil {
		return fmt.Errorf("failed to marshal session data: %w", err)
	}

	key := fmt.Sprintf("session:%s", session.SessionID)
	_, err = kvm.sessionStore.Put(key, data)
	if err != nil {
		return fmt.Errorf("failed to store session %s: %w", session.SessionID, err)
	}

	// Also store by user ID for quick lookup
	userKey := fmt.Sprintf("user:%s:session:%s", session.UserID, session.SessionID)
	_, err = kvm.sessionStore.Put(userKey, data)
	if err != nil {
		log.Printf("[KVManager] Warning: failed to store user session mapping %s: %v", userKey, err)
	}

	log.Printf("[KVManager] Stored session %s for user %s", session.SessionID, session.UserID)
	return nil
}

// GetSession retrieves session data by session ID
func (kvm *KVManager) GetSession(sessionID string) (*SessionData, error) {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.sessionStore == nil {
		return nil, fmt.Errorf("session store not initialized")
	}

	key := fmt.Sprintf("session:%s", sessionID)
	entry, err := kvm.sessionStore.Get(key)
	if err != nil {
		return nil, fmt.Errorf("failed to get session %s: %w", sessionID, err)
	}

	var session SessionData
	err = json.Unmarshal(entry.Value(), &session)
	if err != nil {
		return nil, fmt.Errorf("failed to unmarshal session data: %w", err)
	}

	return &session, nil
}

// GetSessionsByUser retrieves all active sessions for a user
func (kvm *KVManager) GetSessionsByUser(userID string) ([]SessionData, error) {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.sessionStore == nil {
		return nil, fmt.Errorf("session store not initialized")
	}

	var sessions []SessionData
	prefix := fmt.Sprintf("user:%s:session:", userID)

	keys, err := kvm.sessionStore.Keys()
	if err != nil {
		return nil, fmt.Errorf("failed to list session keys: %w", err)
	}

	for _, key := range keys {
		if len(key) >= len(prefix) && key[:len(prefix)] == prefix {
			entry, err := kvm.sessionStore.Get(key)
			if err != nil {
				log.Printf("[KVManager] Warning: failed to get session entry %s: %v", key, err)
				continue
			}

			var session SessionData
			err = json.Unmarshal(entry.Value(), &session)
			if err != nil {
				log.Printf("[KVManager] Warning: failed to unmarshal session from %s: %v", key, err)
				continue
			}

			// Only include active sessions
			if session.IsActive && time.Now().Before(session.ExpiresAt) {
				sessions = append(sessions, session)
			}
		}
	}

	return sessions, nil
}

// DeleteSession removes session data from KV
func (kvm *KVManager) DeleteSession(sessionID, userID string) error {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.sessionStore == nil {
		return fmt.Errorf("session store not initialized")
	}

	// Delete main session entry
	sessionKey := fmt.Sprintf("session:%s", sessionID)
	err := kvm.sessionStore.Delete(sessionKey)
	if err != nil {
		log.Printf("[KVManager] Warning: failed to delete session key %s: %v", sessionKey, err)
	}

	// Delete user mapping entry
	userKey := fmt.Sprintf("user:%s:session:%s", userID, sessionID)
	err = kvm.sessionStore.Delete(userKey)
	if err != nil {
		log.Printf("[KVManager] Warning: failed to delete user session mapping %s: %v", userKey, err)
	}

	log.Printf("[KVManager] Deleted session %s for user %s", sessionID, userID)
	return nil
}

// UpdateSession updates session data in KV
func (kvm *KVManager) UpdateSession(session SessionData) error {
	return kvm.StoreSession(session)
}

// Channel operations

// StoreChannel stores channel data in KV
func (kvm *KVManager) StoreChannel(channel ChannelData) error {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.channelStore == nil {
		return fmt.Errorf("channel store not initialized")
	}

	data, err := json.Marshal(channel)
	if err != nil {
		return fmt.Errorf("failed to marshal channel data: %w", err)
	}

	key := fmt.Sprintf("channel:%s", channel.ChannelID)
	_, err = kvm.channelStore.Put(key, data)
	if err != nil {
		return fmt.Errorf("failed to store channel %s: %w", channel.ChannelID, err)
	}

	log.Printf("[KVManager] Stored channel %s (type: %s)", channel.ChannelID, channel.ChannelType)
	return nil
}

// GetChannel retrieves channel data by channel ID
func (kvm *KVManager) GetChannel(channelID string) (*ChannelData, error) {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.channelStore == nil {
		return nil, fmt.Errorf("channel store not initialized")
	}

	key := fmt.Sprintf("channel:%s", channelID)
	entry, err := kvm.channelStore.Get(key)
	if err != nil {
		return nil, fmt.Errorf("failed to get channel %s: %w", channelID, err)
	}

	var channel ChannelData
	err = json.Unmarshal(entry.Value(), &channel)
	if err != nil {
		return nil, fmt.Errorf("failed to unmarshal channel data: %w", err)
	}

	return &channel, nil
}

// DeleteChannel removes channel data from KV
func (kvm *KVManager) DeleteChannel(channelID string) error {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.channelStore == nil {
		return fmt.Errorf("channel store not initialized")
	}

	key := fmt.Sprintf("channel:%s", channelID)
	err := kvm.channelStore.Delete(key)
	if err != nil {
		return fmt.Errorf("failed to delete channel %s: %w", channelID, err)
	}

	log.Printf("[KVManager] Deleted channel %s", channelID)
	return nil
}

// User-Channel mapping operations

// MapUserToChannel creates a user-channel mapping
func (kvm *KVManager) MapUserToChannel(mapping UserChannelMapping) error {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.userChannelMap == nil {
		return fmt.Errorf("user-channel map store not initialized")
	}

	data, err := json.Marshal(mapping)
	if err != nil {
		return fmt.Errorf("failed to marshal mapping data: %w", err)
	}

	key := fmt.Sprintf("user:%s:channel:%s", mapping.UserID, mapping.ChannelID)
	_, err = kvm.userChannelMap.Put(key, data)
	if err != nil {
		return fmt.Errorf("failed to map user %s to channel %s: %w", mapping.UserID, mapping.ChannelID, err)
	}

	log.Printf("[KVManager] Mapped user %s to channel %s (%s)", mapping.UserID, mapping.ChannelID, mapping.AccessType)
	return nil
}

// GetUserChannels retrieves all channels for a user
func (kvm *KVManager) GetUserChannels(userID string) ([]UserChannelMapping, error) {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.userChannelMap == nil {
		return nil, fmt.Errorf("user-channel map store not initialized")
	}

	var mappings []UserChannelMapping
	prefix := fmt.Sprintf("user:%s:channel:", userID)

	keys, err := kvm.userChannelMap.Keys()
	if err != nil {
		return nil, fmt.Errorf("failed to list mapping keys: %w", err)
	}

	for _, key := range keys {
		if len(key) >= len(prefix) && key[:len(prefix)] == prefix {
			entry, err := kvm.userChannelMap.Get(key)
			if err != nil {
				log.Printf("[KVManager] Warning: failed to get mapping entry %s: %v", key, err)
				continue
			}

			var mapping UserChannelMapping
			err = json.Unmarshal(entry.Value(), &mapping)
			if err != nil {
				log.Printf("[KVManager] Warning: failed to unmarshal mapping from %s: %v", key, err)
				continue
			}

			mappings = append(mappings, mapping)
		}
	}

	return mappings, nil
}

// RemoveUserFromChannel removes a user-channel mapping
func (kvm *KVManager) RemoveUserFromChannel(userID, channelID string) error {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.userChannelMap == nil {
		return fmt.Errorf("user-channel map store not initialized")
	}

	key := fmt.Sprintf("user:%s:channel:%s", userID, channelID)
	err := kvm.userChannelMap.Delete(key)
	if err != nil {
		return fmt.Errorf("failed to remove user %s from channel %s: %w", userID, channelID, err)
	}

	log.Printf("[KVManager] Removed user %s from channel %s", userID, channelID)
	return nil
}

// Cleanup operations

// CleanupExpiredSessions removes expired sessions from KV
func (kvm *KVManager) CleanupExpiredSessions() error {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.sessionStore == nil {
		return fmt.Errorf("session store not initialized")
	}

	now := time.Now()
	cleanedCount := 0

	keys, err := kvm.sessionStore.Keys()
	if err != nil {
		return fmt.Errorf("failed to list session keys for cleanup: %w", err)
	}

	for _, key := range keys {
		if len(key) >= 8 && key[:8] == "session:" {
			entry, err := kvm.sessionStore.Get(key)
			if err != nil {
				log.Printf("[KVManager] Warning: failed to get session entry %s during cleanup: %v", key, err)
				continue
			}

			var session SessionData
			err = json.Unmarshal(entry.Value(), &session)
			if err != nil {
				log.Printf("[KVManager] Warning: failed to unmarshal session from %s during cleanup: %v", key, err)
				continue
			}

			if now.After(session.ExpiresAt) {
				// Delete both session and user mapping entries
				sessionKey := fmt.Sprintf("session:%s", session.SessionID)
				userKey := fmt.Sprintf("user:%s:session:%s", session.UserID, session.SessionID)

				kvm.sessionStore.Delete(sessionKey)
				kvm.sessionStore.Delete(userKey)

				cleanedCount++
			}
		}
	}

	log.Printf("[KVManager] Cleaned up %d expired sessions", cleanedCount)
	return nil
}

// CleanupExpiredChannels removes expired channels from KV
func (kvm *KVManager) CleanupExpiredChannels() error {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	if kvm.channelStore == nil {
		return fmt.Errorf("channel store not initialized")
	}

	now := time.Now()
	cleanedCount := 0

	keys, err := kvm.channelStore.Keys()
	if err != nil {
		return fmt.Errorf("failed to list channel keys for cleanup: %w", err)
	}

	for _, key := range keys {
		if len(key) >= 8 && key[:8] == "channel:" {
			entry, err := kvm.channelStore.Get(key)
			if err != nil {
				log.Printf("[KVManager] Warning: failed to get channel entry %s during cleanup: %v", key, err)
				continue
			}

			var channel ChannelData
			err = json.Unmarshal(entry.Value(), &channel)
			if err != nil {
				log.Printf("[KVManager] Warning: failed to unmarshal channel from %s during cleanup: %v", key, err)
				continue
			}

			if now.After(channel.ExpiresAt) {
				channelKey := fmt.Sprintf("channel:%s", channel.ChannelID)
				kvm.channelStore.Delete(channelKey)

				cleanedCount++
			}
		}
	}

	log.Printf("[KVManager] Cleaned up %d expired channels", cleanedCount)
	return nil
}

// GetStoreStatus returns status information about all KV stores
func (kvm *KVManager) GetStoreStatus() (map[string]interface{}, error) {
	kvm.mu.RLock()
	defer kvm.mu.RUnlock()

	status := make(map[string]interface{})

	// Session store status
	if kvm.sessionStore != nil {
		sessionStatus, err := kvm.sessionStore.Status()
		if err != nil {
			status["sessions"] = map[string]string{"error": err.Error()}
		} else {
			status["sessions"] = map[string]interface{}{
				"bucket":   sessionStatus.Bucket(),
				"values":   sessionStatus.Values(),
				"history":  sessionStatus.History(),
				"ttl":      sessionStatus.TTL().String(),
			}
		}
	}

	// Channel store status
	if kvm.channelStore != nil {
		channelStatus, err := kvm.channelStore.Status()
		if err != nil {
			status["channels"] = map[string]string{"error": err.Error()}
		} else {
			status["channels"] = map[string]interface{}{
				"bucket":   channelStatus.Bucket(),
				"values":   channelStatus.Values(),
				"history":  channelStatus.History(),
				"ttl":      channelStatus.TTL().String(),
			}
		}
	}

	// User-channel map status
	if kvm.userChannelMap != nil {
		mapStatus, err := kvm.userChannelMap.Status()
		if err != nil {
			status["user_channel_map"] = map[string]string{"error": err.Error()}
		} else {
			status["user_channel_map"] = map[string]interface{}{
				"bucket":   mapStatus.Bucket(),
				"values":   mapStatus.Values(),
				"history":  mapStatus.History(),
				"ttl":      mapStatus.TTL().String(),
			}
		}
	}

	return status, nil
}