package nats

import (
	"encoding/json"
	"fmt"
	"log"
	"time"

	"github.com/pocketbase/pocketbase/core"
)

// DataChangeEvent represents a data change event
type DataChangeEvent struct {
	Type        string      `json:"type"`        // "create", "update", "delete"
	Collection  string      `json:"collection"`  // Collection name
	RecordID    string      `json:"record_id"`   // Record ID
	Record      interface{} `json:"record"`      // Record data (for create/update)
	OldRecord   interface{} `json:"old_record"`  // Previous record data (for update)
	UserID      string      `json:"user_id"`     // User who made the change
	Timestamp   int64       `json:"timestamp"`   // Event timestamp
	SiteHost    string      `json:"site_host"`   // User's site host (for federation)
}

// HookManager manages data change hooks for real-time NATS publishing
type HookManager struct {
	natsManager *Manager
	app         core.App
}

// NewHookManager creates a new hook manager
func NewHookManager(app core.App, natsManager *Manager) *HookManager {
	return &HookManager{
		app:         app,
		natsManager: natsManager,
	}
}

// RegisterHooks registers all data change hooks
func (hm *HookManager) RegisterHooks() {
	// Register hooks for collections that need real-time updates
	collections := []string{
		"channels",
		"channel_members",
		"channel_messages",
		"chat_users",
		"private_conversations",
		"private_messages",
		"bots",
		"invitations",
	}

	for _, collection := range collections {
		hm.registerCollectionHooks(collection)
	}

	log.Printf("[NATSHooks] Registered hooks for %d collections", len(collections))
}

// registerCollectionHooks registers hooks for a specific collection
func (hm *HookManager) registerCollectionHooks(collection string) {
	// Record creation hook
	hm.app.OnRecordCreate().BindFunc(func(e *core.RecordEvent) error {
		if e.Record.Collection().Name == collection {
			go hm.handleRecordCreate(e)
		}
		return e.Next()
	})

	// Record update hook
	hm.app.OnRecordUpdate().BindFunc(func(e *core.RecordEvent) error {
		if e.Record.Collection().Name == collection {
			go hm.handleRecordUpdate(e)
		}
		return e.Next()
	})

	// Record delete hook
	hm.app.OnRecordDelete().BindFunc(func(e *core.RecordEvent) error {
		if e.Record.Collection().Name == collection {
			go hm.handleRecordDelete(e)
		}
		return e.Next()
	})
}

// handleRecordCreate handles record creation events
func (hm *HookManager) handleRecordCreate(e *core.RecordEvent) {
	if hm.natsManager == nil {
		return
	}

	event := DataChangeEvent{
		Type:       "create",
		Collection: e.Record.Collection().Name,
		RecordID:   e.Record.Id,
		Record:     hm.sanitizeRecord(e.Record),
		UserID:     hm.getUserID(e),
		Timestamp:  time.Now().Unix(),
		SiteHost:   hm.getSiteHost(e),
	}

	subject := hm.getEventSubject(e.Record.Collection().Name, e.Record.Id)
	hm.publishEvent(subject, event)
}

// handleRecordUpdate handles record update events
func (hm *HookManager) handleRecordUpdate(e *core.RecordEvent) {
	if hm.natsManager == nil {
		return
	}

	event := DataChangeEvent{
		Type:       "update",
		Collection: e.Record.Collection().Name,
		RecordID:   e.Record.Id,
		Record:     hm.sanitizeRecord(e.Record),
		UserID:     hm.getUserID(e),
		Timestamp:  time.Now().Unix(),
		SiteHost:   hm.getSiteHost(e),
	}

	subject := hm.getEventSubject(e.Record.Collection().Name, e.Record.Id)
	hm.publishEvent(subject, event)

	// Special handling for user updates (nickname changes, etc.)
	if e.Record.Collection().Name == "chat_users" {
		hm.handleUserUpdate(e)
	}
}

// handleRecordDelete handles record deletion events
func (hm *HookManager) handleRecordDelete(e *core.RecordEvent) {
	if hm.natsManager == nil {
		return
	}

	event := DataChangeEvent{
		Type:       "delete",
		Collection: e.Record.Collection().Name,
		RecordID:   e.Record.Id,
		Record:     hm.sanitizeRecord(e.Record),
		UserID:     hm.getUserID(e),
		Timestamp:  time.Now().Unix(),
		SiteHost:   hm.getSiteHost(e),
	}

	subject := hm.getEventSubject(e.Record.Collection().Name, e.Record.Id)
	hm.publishEvent(subject, event)

	// Special handling for user deletion
	if e.Record.Collection().Name == "chat_users" {
		hm.handleUserDelete(e)
	}
}

// handleUserUpdate handles specific user update events
func (hm *HookManager) handleUserUpdate(e *core.RecordEvent) {
	// For now, skip the complex change detection since PocketBase RecordEvent doesn't provide Original
	// We can add more sophisticated change detection later if needed
	newNickname := e.Record.GetString("nickname")

	if newNickname != "" {
		// Publish user update event
		userUpdateEvent := map[string]interface{}{
			"type":      "user_update",
			"user_id":   e.Record.Id,
			"nickname":  newNickname,
			"timestamp": time.Now().Unix(),
		}

		subject := "system.user-events" // Use new user events namespace
		hm.publishRawEvent(subject, userUpdateEvent)
	}
}

// handleUserDelete handles user deletion events
func (hm *HookManager) handleUserDelete(e *core.RecordEvent) {
	// Publish user offline event
	userOfflineEvent := map[string]interface{}{
		"type":      "user_offline",
		"user_id":   e.Record.Id,
		"nickname":  e.Record.GetString("nickname"),
		"timestamp": time.Now().Unix(),
	}

	subject := "system.user-events" // Use new user events namespace
	hm.publishRawEvent(subject, userOfflineEvent)
}

// getEventSubject generates the NATS subject for a data change event
func (hm *HookManager) getEventSubject(collection, recordID string) string {
	return fmt.Sprintf("data.%s.%s", collection, recordID)
}

// publishEvent publishes a data change event to NATS
func (hm *HookManager) publishEvent(subject string, event DataChangeEvent) {
	data, err := json.Marshal(event)
	if err != nil {
		log.Printf("[NATSHooks] Failed to marshal event: %v", err)
		return
	}

	hm.publishRawEvent(subject, data)
}

// publishRawEvent publishes raw data to NATS
func (hm *HookManager) publishRawEvent(subject string, data interface{}) {
	if hm.natsManager == nil {
		return
	}

	var jsonData []byte
	var err error

	switch v := data.(type) {
	case []byte:
		jsonData = v
	case string:
		jsonData = []byte(v)
	default:
		jsonData, err = json.Marshal(data)
		if err != nil {
			log.Printf("[NATSHooks] Failed to marshal raw event: %v", err)
			return
		}
	}

	// Publish to NATS
	// Note: In a real implementation, you'd use the actual NATS connection
	// For now, we'll log the event
	log.Printf("[NATSHooks] Publishing to %s: %s", subject, string(jsonData))

	// TODO: Implement actual NATS publishing when we have a connection
	// For now, this is a placeholder for the actual publishing logic
}

// sanitizeRecord removes sensitive fields from record data
func (hm *HookManager) sanitizeRecord(record *core.Record) map[string]interface{} {
	if record == nil {
		return nil
	}

	// Get record data as map
	data := record.PublicExport()

	// Remove sensitive fields based on collection
	sensitiveFields := map[string][]string{
		"chat_users": {"password_hash", "reset_token", "verification_token"},
		// Add other collections as needed
	}

	if fields, exists := sensitiveFields[record.Collection().Name]; exists {
		for _, field := range fields {
			delete(data, field)
		}
	}

	return data
}

// getUserID extracts the user ID from the record
func (hm *HookManager) getUserID(e *core.RecordEvent) string {
	// For user records, use their own ID
	if e.Record.Collection().Name == "chat_users" {
		return e.Record.Id
	}

	// Check if the record has a user reference
	if user := e.Record.GetString("user"); user != "" {
		return user
	}

	// Check if the record has an owner field
	if owner := e.Record.GetString("owner"); owner != "" {
		return owner
	}

	// Check if the record has an author field
	if author := e.Record.GetString("author"); author != "" {
		return author
	}

	return "system"
}

// getSiteHost extracts the site host from the record
func (hm *HookManager) getSiteHost(e *core.RecordEvent) string {
	// Check if the record has site_host field
	if siteHost := e.Record.GetString("site_host"); siteHost != "" {
		return siteHost
	}

	// For user records, get their site host
	if e.Record.Collection().Name == "chat_users" {
		return e.Record.GetString("site_host")
	}

	return ""
}

// PublishSystemEvent publishes a system-level event
func (hm *HookManager) PublishSystemEvent(eventType string, data map[string]interface{}) {
	event := map[string]interface{}{
		"type":      eventType,
		"timestamp": time.Now().Unix(),
	}

	// Merge additional data
	for k, v := range data {
		event[k] = v
	}

	subject := "system." + eventType
	hm.publishRawEvent(subject, event)
}

// PublishUserEvent publishes a user-specific event
func (hm *HookManager) PublishUserEvent(userID, eventType string, data map[string]interface{}) {
	event := map[string]interface{}{
		"type":      eventType,
		"user_id":   userID,
		"timestamp": time.Now().Unix(),
	}

	// Merge additional data
	for k, v := range data {
		event[k] = v
	}

	// Use personal namespace for user-specific events
	subject := fmt.Sprintf("personal.%s.%s", userID, eventType)
	hm.publishRawEvent(subject, event)
}

// PublishChannelEvent publishes a channel-specific event
func (hm *HookManager) PublishChannelEvent(channelID, eventType string, data map[string]interface{}) {
	event := map[string]interface{}{
		"type":       eventType,
		"channel_id": channelID,
		"timestamp":  time.Now().Unix(),
	}

	// Merge additional data
	for k, v := range data {
		event[k] = v
	}

	subject := fmt.Sprintf("channel.%s.%s", channelID, eventType)
	hm.publishRawEvent(subject, event)
}