package websocket

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
)

// UserTopicMapping represents the mapping between a user and their allocated topic prefix
type UserTopicMapping struct {
	UserID        string    `json:"user_id"`
	TopicPrefix   string    `json:"topic_prefix"`
	AllocatedAt   time.Time `json:"allocated_at"`
	ExpiresAt     time.Time `json:"expires_at"`
	LastSeen      time.Time `json:"last_seen"`
	WebSocketConn string    `json:"websocket_conn,omitempty"`
	IsActive      bool      `json:"is_active"`
	TTL           int       `json:"ttl"` // TTL in seconds
}

// UserTopicManager manages user-specific topic prefixes with TTL
type UserTopicManager struct {
	nc           *nats.Conn
	kvStore      nats.KeyValue
	ttlSeconds   int
	cleanupInterval time.Duration
	mappings     map[string]*UserTopicMapping // userID -> mapping
	topicToUser  map[string]string           // topicPrefix -> userID
	mu           sync.RWMutex
	ctx          context.Context
	cancel       context.CancelFunc
}

// NewUserTopicManager creates a new user topic manager
func NewUserTopicManager(nc *nats.Conn, ttlSeconds int) (*UserTopicManager, error) {
	ctx, cancel := context.WithCancel(context.Background())

	utm := &UserTopicManager{
		nc:              nc,
		ttlSeconds:      ttlSeconds,
		cleanupInterval: 30 * time.Second, // Cleanup every 30 seconds
		mappings:        make(map[string]*UserTopicMapping),
		topicToUser:     make(map[string]string),
		ctx:             ctx,
		cancel:          cancel,
	}

	// Initialize JetStream for KV operations
	js, err := nc.JetStream()
	if err != nil {
		cancel()
		return nil, fmt.Errorf("failed to get JetStream context: %w", err)
	}

	// Initialize KV store for persistence
	utm.kvStore, err = js.KeyValue("USER_TOPIC_MAPPINGS")
	if err != nil {
		// Create KV store if it doesn't exist
		utm.kvStore, err = js.CreateKeyValue(&nats.KeyValueConfig{
			Bucket:      "USER_TOPIC_MAPPINGS",
			Description: "User to topic prefix mappings with TTL",
			TTL:         time.Duration(ttlSeconds*2) * time.Second, // Store TTL longer than mapping TTL
			Storage:     nats.FileStorage,
			Replicas:    1,
		})
		if err != nil {
			cancel()
			return nil, fmt.Errorf("failed to create KV store: %w", err)
		}
	}

	// Load existing mappings from KV store
	if err := utm.loadExistingMappings(); err != nil {
		log.Printf("[UserTopicManager] Warning: Failed to load existing mappings: %v", err)
	}

	// Start cleanup goroutine
	go utm.cleanupExpiredMappings()

	return utm, nil
}

// generateTopicPrefix generates a unique topic prefix for a user
func (utm *UserTopicManager) generateTopicPrefix() string {
	// Generate a unique 8-character hex string
	bytes := make([]byte, 4)
	rand.Read(bytes)
	return "user_" + hex.EncodeToString(bytes)
}

// AllocateTopicPrefix allocates a topic prefix for a user
func (utm *UserTopicManager) AllocateTopicPrefix(userID, webSocketConnID string) (*UserTopicMapping, error) {
	utm.mu.Lock()
	defer utm.mu.Unlock()

	// Check if user already has an active mapping
	if existing, exists := utm.mappings[userID]; exists && existing.IsActive {
		// Update last seen and extend TTL
		existing.LastSeen = time.Now()
		existing.ExpiresAt = time.Now().Add(time.Duration(utm.ttlSeconds) * time.Second)
		existing.WebSocketConn = webSocketConnID

		// Persist to KV store
		if err := utm.saveMappingToKV(existing); err != nil {
			log.Printf("[UserTopicManager] Failed to save updated mapping: %v", err)
		}

		return existing, nil
	}

	// Generate new topic prefix
	topicPrefix := utm.generateTopicPrefix()

	// Ensure topic prefix is unique
	for {
		if _, exists := utm.topicToUser[topicPrefix]; !exists {
			break
		}
		topicPrefix = utm.generateTopicPrefix()
	}

	now := time.Now()
	mapping := &UserTopicMapping{
		UserID:        userID,
		TopicPrefix:   topicPrefix,
		AllocatedAt:   now,
		ExpiresAt:     now.Add(time.Duration(utm.ttlSeconds) * time.Second),
		LastSeen:      now,
		WebSocketConn: webSocketConnID,
		IsActive:      true,
		TTL:           utm.ttlSeconds,
	}

	// Store in memory
	utm.mappings[userID] = mapping
	utm.topicToUser[topicPrefix] = userID

	// Persist to KV store
	if err := utm.saveMappingToKV(mapping); err != nil {
		delete(utm.mappings, userID)
		delete(utm.topicToUser, topicPrefix)
		return nil, fmt.Errorf("failed to persist mapping to KV store: %w", err)
	}

	log.Printf("[UserTopicManager] Allocated topic prefix '%s' for user '%s' (conn: %s)",
		topicPrefix, userID, webSocketConnID)

	return mapping, nil
}

// GetUserMapping returns the topic mapping for a user
func (utm *UserTopicManager) GetUserMapping(userID string) (*UserTopicMapping, error) {
	utm.mu.RLock()
	defer utm.mu.RUnlock()

	mapping, exists := utm.mappings[userID]
	if !exists || !mapping.IsActive {
		return nil, fmt.Errorf("no active topic mapping found for user: %s", userID)
	}

	// Check if mapping has expired
	if time.Now().After(mapping.ExpiresAt) {
		return nil, fmt.Errorf("topic mapping expired for user: %s", userID)
	}

	return mapping, nil
}

// UpdateLastSeen updates the last seen time for a user mapping
func (utm *UserTopicManager) UpdateLastSeen(userID string) error {
	utm.mu.Lock()
	defer utm.mu.Unlock()

	mapping, exists := utm.mappings[userID]
	if !exists {
		return fmt.Errorf("no mapping found for user: %s", userID)
	}

	now := time.Now()
	mapping.LastSeen = now
	mapping.ExpiresAt = now.Add(time.Duration(utm.ttlSeconds) * time.Second)

	// Persist to KV store
	if err := utm.saveMappingToKV(mapping); err != nil {
		log.Printf("[UserTopicManager] Failed to save updated mapping: %v", err)
		return err
	}

	return nil
}

// DeallocateTopicPrefix deallocates a topic prefix for a user
func (utm *UserTopicManager) DeallocateTopicPrefix(userID string) error {
	utm.mu.Lock()
	defer utm.mu.Unlock()

	mapping, exists := utm.mappings[userID]
	if !exists {
		return fmt.Errorf("no mapping found for user: %s", userID)
	}

	mapping.IsActive = false
	mapping.LastSeen = time.Now()

	// Remove from memory maps
	delete(utm.mappings, userID)
	delete(utm.topicToUser, mapping.TopicPrefix)

	// Delete from KV store
	if err := utm.kvStore.Delete(userID); err != nil && err != nats.ErrKeyNotFound {
		log.Printf("[UserTopicManager] Failed to delete mapping from KV store: %v", err)
		return err
	}

	log.Printf("[UserTopicManager] Deallocated topic prefix '%s' for user '%s'",
		mapping.TopicPrefix, userID)

	return nil
}

// GetUserTopicPrefix returns the topic prefix for a user's subject
func (utm *UserTopicManager) GetUserTopicPrefix(userID string) (string, error) {
	mapping, err := utm.GetUserMapping(userID)
	if err != nil {
		return "", err
	}
	return mapping.TopicPrefix, nil
}

// TranslateUserSubject translates a user's subject to include their topic prefix
func (utm *UserTopicManager) TranslateUserSubject(userID, originalSubject string) (string, error) {
	topicPrefix, err := utm.GetUserTopicPrefix(userID)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s.%s", topicPrefix, originalSubject), nil
}

// GetActiveUserCount returns the number of active users with topic mappings
func (utm *UserTopicManager) GetActiveUserCount() int {
	utm.mu.RLock()
	defer utm.mu.RUnlock()

	count := 0
	for _, mapping := range utm.mappings {
		if mapping.IsActive && time.Now().Before(mapping.ExpiresAt) {
			count++
		}
	}
	return count
}

// GetAllMappings returns all current mappings (for debugging/admin)
func (utm *UserTopicManager) GetAllMappings() map[string]*UserTopicMapping {
	utm.mu.RLock()
	defer utm.mu.RUnlock()

	result := make(map[string]*UserTopicMapping)
	for userID, mapping := range utm.mappings {
		// Create a copy to avoid concurrent access issues
		mappingCopy := *mapping
		result[userID] = &mappingCopy
	}
	return result
}

// saveMappingToKV saves a mapping to the KV store
func (utm *UserTopicManager) saveMappingToKV(mapping *UserTopicMapping) error {
	data, err := json.Marshal(mapping)
	if err != nil {
		return fmt.Errorf("failed to marshal mapping: %w", err)
	}

	_, err = utm.kvStore.Put(mapping.UserID, data)
	if err != nil {
		return fmt.Errorf("failed to put mapping to KV store: %w", err)
	}

	return nil
}

// loadExistingMappings loads existing mappings from the KV store
func (utm *UserTopicManager) loadExistingMappings() error {
	keys, err := utm.kvStore.Keys()
	if err != nil {
		return fmt.Errorf("failed to get keys from KV store: %w", err)
	}

	for _, key := range keys {
		entry, err := utm.kvStore.Get(key)
		if err != nil {
			log.Printf("[UserTopicManager] Failed to get mapping for key %s: %v", key, err)
			continue
		}

		var mapping UserTopicMapping
		if err := json.Unmarshal(entry.Value(), &mapping); err != nil {
			log.Printf("[UserTopicManager] Failed to unmarshal mapping for key %s: %v", key, err)
			continue
		}

		// Check if mapping is still valid
		if time.Now().Before(mapping.ExpiresAt) {
			utm.mappings[mapping.UserID] = &mapping
			utm.topicToUser[mapping.TopicPrefix] = mapping.UserID
			log.Printf("[UserTopicManager] Loaded mapping for user %s with topic %s",
				mapping.UserID, mapping.TopicPrefix)
		} else {
			// Clean up expired mapping
			utm.kvStore.Delete(key)
		}
	}

	log.Printf("[UserTopicManager] Loaded %d active mappings from KV store", len(utm.mappings))
	return nil
}

// cleanupExpiredMappings periodically cleans up expired mappings
func (utm *UserTopicManager) cleanupExpiredMappings() {
	ticker := time.NewTicker(utm.cleanupInterval)
	defer ticker.Stop()

	for {
		select {
		case <-utm.ctx.Done():
			return
		case <-ticker.C:
			utm.cleanupOnce()
		}
	}
}

// cleanupOnce performs a single cleanup of expired mappings
func (utm *UserTopicManager) cleanupOnce() {
	utm.mu.Lock()
	defer utm.mu.Unlock()

	now := time.Now()
	expiredUsers := make([]string, 0)

	for userID, mapping := range utm.mappings {
		if now.After(mapping.ExpiresAt) {
			expiredUsers = append(expiredUsers, userID)
		}
	}

	for _, userID := range expiredUsers {
		mapping := utm.mappings[userID]
		delete(utm.mappings, userID)
		delete(utm.topicToUser, mapping.TopicPrefix)

		// Delete from KV store
		if err := utm.kvStore.Delete(userID); err != nil && err != nats.ErrKeyNotFound {
			log.Printf("[UserTopicManager] Failed to delete expired mapping from KV store: %v", err)
		}

		log.Printf("[UserTopicManager] Cleaned up expired mapping for user %s (topic: %s)",
			userID, mapping.TopicPrefix)
	}

	if len(expiredUsers) > 0 {
		log.Printf("[UserTopicManager] Cleaned up %d expired mappings", len(expiredUsers))
	}
}

// Close closes the user topic manager
func (utm *UserTopicManager) Close() error {
	utm.cancel()

	// Cleanup all active mappings
	utm.mu.Lock()
	for userID := range utm.mappings {
		utm.DeallocateTopicPrefix(userID)
	}
	utm.mu.Unlock()

	return nil
}