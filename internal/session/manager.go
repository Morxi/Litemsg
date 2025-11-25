package session

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

// UserSession represents a user session with temporary NATS channel
type UserSession struct {
	ID          string    `json:"id"`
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

// SessionManager manages user sessions and their NATS channels
type SessionManager struct {
	app                core.App
	natsManager        *nats.Manager
	sessions           map[string]*UserSession // In-memory cache
	sessionCleanupDone chan struct{}
	maxSessionsPerUser int
	mutex              sync.RWMutex
}

// NewSessionManager creates a new session manager
func NewSessionManager(app core.App, natsManager *nats.Manager) *SessionManager {
	return &SessionManager{
		app:                app,
		natsManager:        natsManager,
		sessions:           make(map[string]*UserSession),
		sessionCleanupDone: make(chan struct{}),
		maxSessionsPerUser: 5, // Maximum 5 concurrent sessions per user
	}
}

// Start initializes the session manager and starts cleanup routine
func (sm *SessionManager) Start() error {
	sm.mutex.Lock()
	defer sm.mutex.Unlock()

	// Load existing active sessions from database
	if err := sm.loadActiveSessions(); err != nil {
		return fmt.Errorf("failed to load active sessions: %w", err)
	}

	// Start session cleanup routine
	go sm.sessionCleanupRoutine()

	log.Printf("[SessionManager] Started with %d active sessions", len(sm.sessions))
	return nil
}

// Stop stops the session manager and cleans up resources
func (sm *SessionManager) Stop() {
	close(sm.sessionCleanupDone)

	sm.mutex.Lock()
	defer sm.mutex.Unlock()

	// Deactivate all sessions
	for _, session := range sm.sessions {
		sm.deactivateSessionUnsafe(session.ID)
	}

	log.Println("[SessionManager] Stopped")
}

// CreateSession creates a new user session with temporary NATS channel
func (sm *SessionManager) CreateSession(userID, pubkey, userAgent, ipAddress string) (*UserSession, error) {
	sm.mutex.Lock()
	defer sm.mutex.Unlock()

	// Check if user has reached maximum sessions limit
	activeCount := sm.countActiveSessionsForUserUnsafe(userID)
	if activeCount >= sm.maxSessionsPerUser {
		return nil, fmt.Errorf("maximum sessions (%d) reached for user", sm.maxSessionsPerUser)
	}

	// Generate unique session ID and NATS channel
	sessionID, err := generateSessionID()
	if err != nil {
		return nil, fmt.Errorf("failed to generate session ID: %w", err)
	}

	natsChannel := fmt.Sprintf("saved.%s.%s", userID, sessionID)

	// Create session record
	session := &UserSession{
		ID:          sessionID,
		UserID:      userID,
		Pubkey:      pubkey,
		NATSChannel: natsChannel,
		IsActive:    true,
		CreatedAt:   time.Now(),
		ExpiresAt:   time.Now().Add(24 * time.Hour), // 24 hour default expiration
		LastActive:  time.Now(),
		UserAgent:   userAgent,
		IPAddress:   ipAddress,
	}

	// Save to database
	if err := sm.saveSessionToDB(session); err != nil {
		return nil, fmt.Errorf("failed to save session to database: %w", err)
	}

	// Setup NATS stream for this session
	if err := sm.setupNATSStream(session); err != nil {
		log.Printf("[SessionManager] Warning: Failed to setup NATS stream for session %s: %v", sessionID, err)
	}

	// Cache in memory
	sm.sessions[sessionID] = session

	log.Printf("[SessionManager] Created session %s for user %s (channel: %s)", sessionID, userID, natsChannel)
	return session, nil
}

// GetSession retrieves a session by ID
func (sm *SessionManager) GetSession(sessionID string) (*UserSession, error) {
	sm.mutex.RLock()
	defer sm.mutex.RUnlock()

	// Check in-memory cache first
	if session, exists := sm.sessions[sessionID]; exists {
		// Check if session is still valid
		if time.Now().Before(session.ExpiresAt) && session.IsActive {
			return session, nil
		}
		// Session expired, remove from cache
		delete(sm.sessions, sessionID)
	}

	// Fallback to database lookup
	return sm.loadSessionFromDB(sessionID)
}

// GetActiveSessionForUser returns the most recent active session for a user
func (sm *SessionManager) GetActiveSessionForUser(userID string) (*UserSession, error) {
	sm.mutex.RLock()
	defer sm.mutex.RUnlock()

	var mostRecentSession *UserSession
	var mostRecentTime time.Time

	for _, session := range sm.sessions {
		if session.UserID == userID && session.IsActive && time.Now().Before(session.ExpiresAt) {
			if session.LastActive.After(mostRecentTime) {
				mostRecentTime = session.LastActive
				mostRecentSession = session
			}
		}
	}

	if mostRecentSession != nil {
		return mostRecentSession, nil
	}

	// Fallback to database lookup
	return sm.loadActiveSessionFromDB(userID)
}

// RefreshSession extends a session's expiration time
func (sm *SessionManager) RefreshSession(sessionID string) error {
	sm.mutex.Lock()
	defer sm.mutex.Unlock()

	session, exists := sm.sessions[sessionID]
	if !exists {
		// Try to load from database
		loadedSession, err := sm.loadSessionFromDB(sessionID)
		if err != nil {
			return fmt.Errorf("session not found: %w", err)
		}
		session = loadedSession
	}

	// Extend expiration by 24 hours from now
	session.ExpiresAt = time.Now().Add(24 * time.Hour)
	session.LastActive = time.Now()

	// Update in database
	if err := sm.updateSessionInDB(session); err != nil {
		return fmt.Errorf("failed to update session in database: %w", err)
	}

	// Update cache
	sm.sessions[sessionID] = session

	log.Printf("[SessionManager] Refreshed session %s for user %s", sessionID, session.UserID)
	return nil
}

// DeactivateSession deactivates a session and cleans up its NATS stream
func (sm *SessionManager) DeactivateSession(sessionID string) error {
	sm.mutex.Lock()
	defer sm.mutex.Unlock()

	return sm.deactivateSessionUnsafe(sessionID)
}

// AuthorizeChannelAccess checks if a user has permission to access a NATS channel
func (sm *SessionManager) AuthorizeChannelAccess(userID, channelName string) bool {
	// Channel naming pattern: saved.{userID}.{sessionID}
	if len(channelName) < 10 || !channelName[:6] == "saved." {
		return false
	}

	parts := fmt.Sprintf("%s", channelName[6:]) // Remove "saved." prefix
	if len(parts) < 3 {
		return false
	}

	channelUserID := parts[:len(parts)-1] // Extract user ID
	channelUserID = channelUserID[:len(channelUserID)-1] // Remove session separator

	// Channel must belong to the requesting user
	if channelUserID != userID {
		return false
	}

	// Verify session exists and is active
	sessionID := parts[len(parts)-1:] // Get session ID
	session, err := sm.GetSession(sessionID)
	if err != nil {
		return false
	}

	return session.IsActive && time.Now().Before(session.ExpiresAt)
}

// GetSessionByNATSChannel finds a session by its NATS channel
func (sm *SessionManager) GetSessionByNATSChannel(channel string) (*UserSession, error) {
	sm.mutex.RLock()
	defer sm.mutex.RUnlock()

	for _, session := range sm.sessions {
		if session.NATSChannel == channel {
			return session, nil
		}
	}

	// Fallback to database lookup
	return sm.loadSessionByNATSChannelFromDB(channel)
}

// Private helper methods

func (sm *SessionManager) loadActiveSessions() error {
	records, err := sm.app.FindRecordsByFilter(
		"user_sessions",
		"is_active = {:active} AND expires_at > {:now}",
		"",
		0, 0,
		map[string]interface{}{
			"active": true,
			"now":    time.Now(),
		},
	)
	if err != nil {
		return err
	}

	for _, record := range records {
		session := sm.recordToSession(record)
		if time.Now().Before(session.ExpiresAt) {
			sm.sessions[session.ID] = session
		}
	}

	return nil
}

func (sm *SessionManager) sessionCleanupRoutine() {
	ticker := time.NewTicker(1 * time.Hour)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			sm.cleanupExpiredSessions()
		case <-sm.sessionCleanupDone:
			return
		}
	}
}

func (sm *SessionManager) cleanupExpiredSessions() {
	sm.mutex.Lock()
	defer sm.mutex.Unlock()

	now := time.Now()
	var expiredCount int

	for sessionID, session := range sm.sessions {
		if now.After(session.ExpiresAt) {
			sm.deactivateSessionUnsafe(sessionID)
			expiredCount++
		}
	}

	if expiredCount > 0 {
		log.Printf("[SessionManager] Cleaned up %d expired sessions", expiredCount)
	}
}

func (sm *SessionManager) deactivateSessionUnsafe(sessionID string) error {
	session, exists := sm.sessions[sessionID]
	if !exists {
		return fmt.Errorf("session %s not found", sessionID)
	}

	// Mark as inactive in database
	session.IsActive = false
	if err := sm.updateSessionInDB(session); err != nil {
		log.Printf("[SessionManager] Warning: Failed to mark session %s as inactive: %v", sessionID, err)
	}

	// Close NATS stream
	if sm.natsManager != nil {
		if err := sm.natsManager.CloseStream(session.NATSChannel); err != nil {
			log.Printf("[SessionManager] Warning: Failed to close NATS stream %s: %v", session.NATSChannel, err)
		}
	}

	// Remove from cache
	delete(sm.sessions, sessionID)

	log.Printf("[SessionManager] Deactivated session %s for user %s", sessionID, session.UserID)
	return nil
}

func (sm *SessionManager) countActiveSessionsForUserUnsafe(userID string) int {
	count := 0
	for _, session := range sm.sessions {
		if session.UserID == userID && session.IsActive && time.Now().Before(session.ExpiresAt) {
			count++
		}
	}
	return count
}

func (sm *SessionManager) setupNATSStream(session *UserSession) error {
	if sm.natsManager == nil {
		return fmt.Errorf("NATS manager not available")
	}

	// Create a stream for the session's saved messages
	// Stream configuration will be handled by the NATS manager
	log.Printf("[SessionManager] Setting up NATS stream for session %s: %s", session.ID, session.NATSChannel)
	return nil
}

// Database operations

func (sm *SessionManager) saveSessionToDB(session *UserSession) error {
	collection, err := sm.app.FindCollectionByNameOrId("user_sessions")
	if err != nil {
		return err
	}

	record := core.NewRecord(collection)
	record.Set("id", session.ID)
	record.Set("user_id", session.UserID)
	record.Set("pubkey", session.Pubkey)
	record.Set("nats_channel", session.NATSChannel)
	record.Set("is_active", session.IsActive)
	record.Set("expires_at", session.ExpiresAt)
	record.Set("user_agent", session.UserAgent)
	record.Set("ip_address", session.IPAddress)

	return sm.app.Save(record)
}

func (sm *SessionManager) updateSessionInDB(session *UserSession) error {
	records, err := sm.app.FindRecordsByFilter("user_sessions", "id = {:id}", "", 1, 0, map[string]interface{}{"id": session.ID})
	if err != nil || len(records) == 0 {
		return fmt.Errorf("session not found in database")
	}

	record := records[0]
	record.Set("is_active", session.IsActive)
	record.Set("expires_at", session.ExpiresAt)
	record.Set("last_active", session.LastActive)

	return sm.app.Save(record)
}

func (sm *SessionManager) loadSessionFromDB(sessionID string) (*UserSession, error) {
	records, err := sm.app.FindRecordsByFilter("user_sessions", "id = {:id}", "", 1, 0, map[string]interface{}{"id": sessionID})
	if err != nil || len(records) == 0 {
		return nil, fmt.Errorf("session not found")
	}

	return sm.recordToSession(records[0]), nil
}

func (sm *SessionManager) loadActiveSessionFromDB(userID string) (*UserSession, error) {
	records, err := sm.app.FindRecordsByFilter(
		"user_sessions",
		"user_id = {:user_id} AND is_active = {:active} AND expires_at > {:now}",
		"-last_active",
		1, 0,
		map[string]interface{}{
			"user_id": userID,
			"active":  true,
			"now":     time.Now(),
		},
	)
	if err != nil || len(records) == 0 {
		return nil, fmt.Errorf("no active session found for user")
	}

	return sm.recordToSession(records[0]), nil
}

func (sm *SessionManager) loadSessionByNATSChannelFromDB(channel string) (*UserSession, error) {
	records, err := sm.app.FindRecordsByFilter("user_sessions", "nats_channel = {:channel}", "", 1, 0, map[string]interface{}{"channel": channel})
	if err != nil || len(records) == 0 {
		return nil, fmt.Errorf("session not found for channel")
	}

	return sm.recordToSession(records[0]), nil
}

func (sm *SessionManager) recordToSession(record *core.Record) *UserSession {
	return &UserSession{
		ID:          record.GetString("id"),
		UserID:      record.GetString("user_id"),
		Pubkey:      record.GetString("pubkey"),
		NATSChannel: record.GetString("nats_channel"),
		IsActive:    record.GetBool("is_active"),
		CreatedAt:   record.GetDateTime("created").Time(),
		ExpiresAt:   record.GetDateTime("expires_at").Time(),
		LastActive:  record.GetDateTime("last_active").Time(),
		UserAgent:   record.GetString("user_agent"),
		IPAddress:   record.GetString("ip_address"),
	}
}

// Utility functions

func generateSessionID() (string, error) {
	bytes := make([]byte, 16)
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	return hex.EncodeToString(bytes), nil
}