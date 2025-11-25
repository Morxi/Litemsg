package websocket

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/nats-io/nats.go"
)

// MessageType represents the type of WebSocket message
type MessageType string

const (
	MessageTypeSubscribe      MessageType = "sub"
	MessageTypeUnsubscribe    MessageType = "unsub"
	MessageTypePublish        MessageType = "pub"
	MessageTypeMessage        MessageType = "msg"
	MessageTypeError          MessageType = "error"
	MessageTypePing           MessageType = "ping"
	MessageTypePong           MessageType = "pong"
	MessageTypeUserTopic      MessageType = "user_topic"
	MessageTypeTopicHeartbeat MessageType = "topic_heartbeat"
)

// WSMessage represents a WebSocket message
type WSMessage struct {
	Type      MessageType `json:"type"`
	Subject   string      `json:"subject,omitempty"`
	Queue     string      `json:"queue,omitempty"`
	Data      string      `json:"data,omitempty"`
	Timestamp int64       `json:"timestamp,omitempty"`
	Stream    string      `json:"stream,omitempty"`
	Seq       uint64      `json:"seq,omitempty"`
	RequestID string      `json:"request_id,omitempty"`
	Error     string      `json:"error,omitempty"`
}

// Client represents a WebSocket client connection
type Client struct {
	ID           string
	WS           *websocket.Conn
	NC           *nats.Conn
	Subs         map[string]*nats.Subscription
	SendChan     chan []byte
	mu           sync.RWMutex
	LastPing     time.Time
	UserID       string            // Optional user ID for authenticated connections
	TopicMapping *UserTopicMapping // User's topic mapping if authenticated
	TopicManager *UserTopicManager // Reference to topic manager
}

// Manager manages WebSocket connections and NATS proxy functionality
type Manager struct {
	clients      map[string]*Client
	natsURL      string
	register     chan *Client
	unregister   chan *Client
	mu           sync.RWMutex
	topicManager *UserTopicManager
	ttlSeconds   int
}

// NewManager creates a new WebSocket manager
func NewManager(natsURL string) *Manager {
	return &Manager{
		clients:    make(map[string]*Client),
		natsURL:    natsURL,
		register:   make(chan *Client),
		unregister: make(chan *Client),
		ttlSeconds: 3600, // Default TTL: 1 hour
	}
}

// NewManagerWithTopicManager creates a new WebSocket manager with user topic management
func NewManagerWithTopicManager(natsURL string, ttlSeconds int) (*Manager, error) {
	// Connect to NATS first
	nc, err := nats.Connect(natsURL)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to NATS: %w", err)
	}

	// Create topic manager
	topicManager, err := NewUserTopicManager(nc, ttlSeconds)
	if err != nil {
		nc.Close()
		return nil, fmt.Errorf("failed to create topic manager: %w", err)
	}

	manager := &Manager{
		clients:      make(map[string]*Client),
		natsURL:      natsURL,
		register:     make(chan *Client),
		unregister:   make(chan *Client),
		topicManager: topicManager,
		ttlSeconds:   ttlSeconds,
	}

	return manager, nil
}

// Start starts the WebSocket manager
func (m *Manager) Start() {
	go m.handleClients()
}

// Stop stops the WebSocket manager
func (m *Manager) Stop() {
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, client := range m.clients {
		m.closeClient(client)
	}
}

// HandleConnection handles a new WebSocket connection
func (m *Manager) HandleConnection(w http.ResponseWriter, r *http.Request) {
	// Accept WebSocket connection using coder/websocket
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		OriginPatterns: []string{"*"}, // Allow all origins in development
	})
	if err != nil {
		log.Printf("WebSocket accept error: %v", err)
		return
	}

	// Generate unique client ID
	clientID := fmt.Sprintf("client_%d_%d", time.Now().UnixNano(), len(m.clients))

	// Connect to NATS
	nc, err := nats.Connect(m.natsURL)
	if err != nil {
		log.Printf("NATS connection error for client %s: %v", clientID, err)
		conn.Close(websocket.StatusInternalError, "NATS connection failed")
		return
	}

	// Extract user ID from query parameters or headers (for authenticated connections)
	userID := r.URL.Query().Get("user_id")
	if userID == "" {
		userID = r.Header.Get("X-User-ID")
	}

	client := &Client{
		ID:           clientID,
		WS:           conn,
		NC:           nc,
		Subs:         make(map[string]*nats.Subscription),
		SendChan:     make(chan []byte, 256),
		LastPing:     time.Now(),
		UserID:       userID,
		TopicManager: m.topicManager,
	}

	// If user is authenticated and topic manager is available, allocate topic prefix
	if userID != "" && m.topicManager != nil {
		mapping, err := m.topicManager.AllocateTopicPrefix(userID, clientID)
		if err != nil {
			log.Printf("Failed to allocate topic prefix for user %s: %v", userID, err)
			// Continue without topic prefix - user can still use public channels
		} else {
			client.TopicMapping = mapping
			log.Printf("Allocated topic prefix '%s' for user %s (client: %s)",
				mapping.TopicPrefix, userID, clientID)
		}
	}

	// Register client
	m.register <- client

	// Start client goroutines
	go m.readPump(client)
	go m.writePump(client)
}

// handleClients manages client registration and unregistration
func (m *Manager) handleClients() {
	for {
		select {
		case client := <-m.register:
			m.mu.Lock()
			m.clients[client.ID] = client
			m.mu.Unlock()
			log.Printf("Client %s connected, total clients: %d", client.ID, len(m.clients))

		case client := <-m.unregister:
			m.mu.Lock()
			if _, exists := m.clients[client.ID]; exists {
				delete(m.clients, client.ID)
				m.closeClient(client)
			}
			m.mu.Unlock()
			log.Printf("Client %s disconnected, total clients: %d", client.ID, len(m.clients))
		}
	}
}

// readPump handles messages from the WebSocket client using coder/websocket
func (m *Manager) readPump(client *Client) {
	defer func() {
		m.unregister <- client
	}()

	ctx := context.Background()

	// Main read loop
	for {
		var msg WSMessage
		err := wsjson.Read(ctx, client.WS, &msg)
		if err != nil {
			if websocket.CloseStatus(err) == websocket.StatusNormalClosure ||
				websocket.CloseStatus(err) == websocket.StatusGoingAway {
				log.Printf("Client %s closed connection normally", client.ID)
			} else {
				log.Printf("WebSocket read error for client %s: %v", client.ID, err)
			}
			break
		}

		m.handleMessage(client, &msg)
	}
}

// writePump handles sending messages to the WebSocket client using coder/websocket
func (m *Manager) writePump(client *Client) {
	ctx := context.Background()
	defer func() {
		client.WS.Close(websocket.StatusInternalError, "write pump closed")
	}()

	ticker := time.NewTicker(54 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case message, ok := <-client.SendChan:
			if !ok {
				client.WS.Close(websocket.StatusNormalClosure, "")
				return
			}

			// ⚡️⚡️⚡️ 修正开始 ⚡️⚡️⚡️

			// 1. 设置超时
			writeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)

			// 2. 获取一个 Writer，并指定类型为 Text (这是关键！避免浏览器当成 Blob)
			w, err := client.WS.Writer(writeCtx, websocket.MessageText)
			if err != nil {
				cancel()
				return
			}

			// 3. 直接把 NATS 的原始 JSON 字节写入
			// 不经过 json.Marshal，原样转发
			_, err = w.Write(message)
			if err != nil {
				// 写入出错
				cancel()
				return
			}

			// 4. 必须显式 Close writer 才能把帧发出去
			if err := w.Close(); err != nil {
				cancel()
				return
			}

			cancel() // 释放 Context
		case <-ticker.C:
			// Send ping using coder/websocket
			err := client.WS.Ping(ctx)
			if err != nil {
				return
			}
		}
	}
}

// handleMessage processes incoming messages from WebSocket clients
func (m *Manager) handleMessage(client *Client, msg *WSMessage) {
	msg.Timestamp = time.Now().Unix()

	switch msg.Type {
	case MessageTypeSubscribe:
		m.handleSubscribe(client, msg)
	case MessageTypeUnsubscribe:
		m.handleUnsubscribe(client, msg)
	case MessageTypePublish:
		m.handlePublish(client, msg)
	case MessageTypePing:
		m.handlePing(client, msg)
	case MessageTypePong:
		client.LastPing = time.Now()
	case MessageTypeUserTopic:
		m.handleUserTopic(client, msg)
	case MessageTypeTopicHeartbeat:
		m.handleTopicHeartbeat(client, msg)
	default:
		m.sendError(client, "Unknown message type", msg.RequestID)
	}
}

// handleSubscribe handles NATS subscription requests
func (m *Manager) handleSubscribe(client *Client, msg *WSMessage) {
	client.mu.Lock()
	defer client.mu.Unlock()

	// Translate subject for user if they have a topic mapping
	subject := m.translateSubjectForUser(client, msg.Subject)

	log.Printf("[WebSocket] Client %s subscribing to subject: %s (original: %s)", client.ID, subject, msg.Subject)

	subID := fmt.Sprintf("%s_%s", client.ID, subject)
	if _, exists := client.Subs[subID]; exists {
		log.Printf("[WebSocket] Client %s already subscribed to %s", client.ID, subject)
		m.sendError(client, "Already subscribed to subject", msg.RequestID)
		return
	}

	var sub *nats.Subscription
	var err error

	if msg.Queue != "" {
		log.Printf("[WebSocket] Client %s queue subscribing to %s with queue %s", client.ID, subject, msg.Queue)
		sub, err = client.NC.QueueSubscribe(subject, msg.Queue, func(natsMsg *nats.Msg) {
			m.forwardNATSMessage(client, natsMsg)
		})
	} else {
		log.Printf("[WebSocket] Client %s subscribing to %s", client.ID, subject)
		sub, err = client.NC.Subscribe(subject, func(natsMsg *nats.Msg) {
			m.forwardNATSMessage(client, natsMsg)
		})
	}

	if err != nil {
		log.Printf("[WebSocket] Client %s subscription failed for %s: %v", client.ID, subject, err)
		m.sendError(client, fmt.Sprintf("Subscription failed: %v", err), msg.RequestID)
		return
	}

	log.Printf("[WebSocket] Client %s successfully subscribed to %s", client.ID, subject)
	client.Subs[subID] = sub

	response := WSMessage{
		Type:      MessageTypeSubscribe,
		Subject:   msg.Subject,
		RequestID: msg.RequestID,
		Timestamp: time.Now().Unix(),
	}
	m.sendMessage(client, response)
}

// handleUnsubscribe handles NATS unsubscription requests
func (m *Manager) handleUnsubscribe(client *Client, msg *WSMessage) {
	client.mu.Lock()
	defer client.mu.Unlock()

	subID := fmt.Sprintf("%s_%s", client.ID, msg.Subject)
	sub, exists := client.Subs[subID]
	if !exists {
		m.sendError(client, "Not subscribed to subject", msg.RequestID)
		return
	}

	if err := sub.Unsubscribe(); err != nil {
		m.sendError(client, fmt.Sprintf("Unsubscribe failed: %v", err), msg.RequestID)
		return
	}

	delete(client.Subs, subID)

	response := WSMessage{
		Type:      MessageTypeUnsubscribe,
		Subject:   msg.Subject,
		RequestID: msg.RequestID,
		Timestamp: time.Now().Unix(),
	}
	m.sendMessage(client, response)
}

// handlePublish handles NATS publish requests
func (m *Manager) handlePublish(client *Client, msg *WSMessage) {
	// Translate subject for user if they have a topic mapping
	subject := m.translateSubjectForUser(client, msg.Subject)

	if err := client.NC.Publish(subject, []byte(msg.Data)); err != nil {
		m.sendError(client, fmt.Sprintf("Publish failed: %v", err), msg.RequestID)
		return
	}

	response := WSMessage{
		Type:      MessageTypePublish,
		Subject:   subject, // Return the translated subject
		RequestID: msg.RequestID,
		Timestamp: time.Now().Unix(),
	}
	m.sendMessage(client, response)
}

// handlePing handles ping messages
func (m *Manager) handlePing(client *Client, msg *WSMessage) {
	response := WSMessage{
		Type:      MessageTypePong,
		RequestID: msg.RequestID,
		Timestamp: time.Now().Unix(),
	}
	m.sendMessage(client, response)
}

// forwardNATSMessage forwards NATS messages to WebSocket clients
func (m *Manager) forwardNATSMessage(client *Client, natsMsg *nats.Msg) {
	// Debug log the raw NATS message data
	log.Printf("[WebSocket] Forwarding NATS message: subject=%s, data_len=%d, data_prefix=%s",
		natsMsg.Subject, len(natsMsg.Data), string(natsMsg.Data)[:min(50, len(natsMsg.Data))])

	msg := WSMessage{
		Type:      MessageTypeMessage,
		Subject:   natsMsg.Subject,
		Data:      string(natsMsg.Data),
		Timestamp: time.Now().Unix(),
	}
	// Stream and sequence info are not available in basic NATS subscriptions
	// They would be available for JetStream subscriptions
	m.sendMessage(client, msg)
}

// min helper function
func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// sendMessage sends a message to a WebSocket client
func (m *Manager) sendMessage(client *Client, msg WSMessage) {
	data, err := json.Marshal(msg)
	if err != nil {
		log.Printf("Failed to marshal message for client %s: %v", client.ID, err)
		return
	}

	select {
	case client.SendChan <- data:
	default:
		log.Printf("Send channel full for client %s, dropping message", client.ID)
	}
}

// sendError sends an error message to a WebSocket client
func (m *Manager) sendError(client *Client, error string, requestID string) {
	msg := WSMessage{
		Type:      MessageTypeError,
		Error:     error,
		RequestID: requestID,
		Timestamp: time.Now().Unix(),
	}
	m.sendMessage(client, msg)
}

// closeClient closes a client connection and cleans up resources
func (m *Manager) closeClient(client *Client) {
	client.mu.Lock()
	defer client.mu.Unlock()

	// Deallocate user topic prefix if user is authenticated
	if client.UserID != "" && client.TopicManager != nil {
		if err := client.TopicManager.DeallocateTopicPrefix(client.UserID); err != nil {
			log.Printf("Failed to deallocate topic prefix for user %s: %v", client.UserID, err)
		} else {
			log.Printf("Deallocated topic prefix for user %s on disconnect", client.UserID)
		}
	}

	// Close NATS connection
	if client.NC != nil {
		client.NC.Close()
	}

	// Close WebSocket connection
	if client.WS != nil {
		client.WS.Close(websocket.StatusNormalClosure, "Client closed")
	}

	// Close send channel
	close(client.SendChan)

	log.Printf("Client %s resources cleaned up", client.ID)
}

// GetStats returns manager statistics
func (m *Manager) GetStats() map[string]interface{} {
	m.mu.RLock()
	defer m.mu.RUnlock()

	stats := make(map[string]interface{})
	stats["total_clients"] = len(m.clients)
	stats["nats_url"] = m.natsURL

	clients := make([]map[string]interface{}, 0, len(m.clients))
	for _, client := range m.clients {
		client.mu.RLock()
		clientInfo := map[string]interface{}{
			"id":            client.ID,
			"subscriptions": len(client.Subs),
			"last_ping":     client.LastPing,
		}
		client.mu.RUnlock()
		clients = append(clients, clientInfo)
	}
	stats["clients"] = clients

	// Add topic manager stats if available
	if m.topicManager != nil {
		stats["active_user_topics"] = m.topicManager.GetActiveUserCount()
		stats["ttl_seconds"] = m.ttlSeconds
	}

	return stats
}

// handleUserTopic handles user topic-related requests
func (m *Manager) handleUserTopic(client *Client, msg *WSMessage) {
	if client.UserID == "" {
		m.sendError(client, "User authentication required for topic operations", msg.RequestID)
		return
	}

	if client.TopicManager == nil {
		m.sendError(client, "Topic manager not available", msg.RequestID)
		return
	}

	// Parse the user topic request
	var request struct {
		Action  string `json:"action"` // "get", "heartbeat", "translate"
		Subject string `json:"subject,omitempty"`
	}

	if err := json.Unmarshal([]byte(msg.Data), &request); err != nil {
		m.sendError(client, "Invalid request format", msg.RequestID)
		return
	}

	switch request.Action {
	case "get":
		mapping, err := client.TopicManager.GetUserMapping(client.UserID)
		if err != nil {
			m.sendError(client, err.Error(), msg.RequestID)
			return
		}

		response := WSMessage{
			Type: MessageTypeUserTopic,
			Data: fmt.Sprintf(`{"topic_prefix":"%s","expires_at":"%s","is_active":%t}`,
				mapping.TopicPrefix, mapping.ExpiresAt.Format(time.RFC3339), mapping.IsActive),
			RequestID: msg.RequestID,
			Timestamp: time.Now().Unix(),
		}
		m.sendMessage(client, response)

	case "heartbeat":
		err := client.TopicManager.UpdateLastSeen(client.UserID)
		if err != nil {
			m.sendError(client, err.Error(), msg.RequestID)
			return
		}

		response := WSMessage{
			Type:      MessageTypeUserTopic,
			Data:      `{"status":"heartbeat_updated"}`,
			RequestID: msg.RequestID,
			Timestamp: time.Now().Unix(),
		}
		m.sendMessage(client, response)

	case "translate":
		if request.Subject == "" {
			m.sendError(client, "Subject is required for translation", msg.RequestID)
			return
		}

		translated, err := client.TopicManager.TranslateUserSubject(client.UserID, request.Subject)
		if err != nil {
			m.sendError(client, err.Error(), msg.RequestID)
			return
		}

		response := WSMessage{
			Type:      MessageTypeUserTopic,
			Data:      fmt.Sprintf(`{"original":"%s","translated":"%s"}`, request.Subject, translated),
			RequestID: msg.RequestID,
			Timestamp: time.Now().Unix(),
		}
		m.sendMessage(client, response)

	default:
		m.sendError(client, "Unknown action: "+request.Action, msg.RequestID)
	}
}

// handleTopicHeartbeat handles topic heartbeat requests
func (m *Manager) handleTopicHeartbeat(client *Client, msg *WSMessage) {
	if client.UserID == "" || client.TopicManager == nil {
		// Ignore heartbeat for unauthenticated clients or when topic manager is not available
		return
	}

	err := client.TopicManager.UpdateLastSeen(client.UserID)
	if err != nil {
		log.Printf("Failed to update topic heartbeat for user %s: %v", client.UserID, err)
	}

	// Send pong response
	response := WSMessage{
		Type:      MessageTypePong,
		RequestID: msg.RequestID,
		Timestamp: time.Now().Unix(),
	}
	m.sendMessage(client, response)
}

// translateSubjectForUser translates a subject for a specific user if they have a topic mapping
func (m *Manager) translateSubjectForUser(client *Client, subject string) string {
	if client.TopicMapping != nil && client.TopicMapping.TopicPrefix != "" {
		return fmt.Sprintf("%s.%s", client.TopicMapping.TopicPrefix, subject)
	}
	return subject
}

// Implement UserTopicManager interface methods

// AllocateTopicPrefix delegates to the internal topic manager
func (m *Manager) AllocateTopicPrefix(userID, webSocketConnID string) (*UserTopicMapping, error) {
	if m.topicManager == nil {
		return nil, fmt.Errorf("topic manager not initialized")
	}
	return m.topicManager.AllocateTopicPrefix(userID, webSocketConnID)
}

// GetUserMapping delegates to the internal topic manager
func (m *Manager) GetUserMapping(userID string) (*UserTopicMapping, error) {
	if m.topicManager == nil {
		return nil, fmt.Errorf("topic manager not initialized")
	}
	return m.topicManager.GetUserMapping(userID)
}

// UpdateLastSeen delegates to the internal topic manager
func (m *Manager) UpdateLastSeen(userID string) error {
	if m.topicManager == nil {
		return fmt.Errorf("topic manager not initialized")
	}
	return m.topicManager.UpdateLastSeen(userID)
}

// DeallocateTopicPrefix delegates to the internal topic manager
func (m *Manager) DeallocateTopicPrefix(userID string) error {
	if m.topicManager == nil {
		return fmt.Errorf("topic manager not initialized")
	}
	return m.topicManager.DeallocateTopicPrefix(userID)
}

// GetUserTopicPrefix delegates to the internal topic manager
func (m *Manager) GetUserTopicPrefix(userID string) (string, error) {
	if m.topicManager == nil {
		return "", fmt.Errorf("topic manager not initialized")
	}
	return m.topicManager.GetUserTopicPrefix(userID)
}

// TranslateUserSubject delegates to the internal topic manager
func (m *Manager) TranslateUserSubject(userID, originalSubject string) (string, error) {
	if m.topicManager == nil {
		return "", fmt.Errorf("topic manager not initialized")
	}
	return m.topicManager.TranslateUserSubject(userID, originalSubject)
}

// GetActiveUserCount delegates to the internal topic manager
func (m *Manager) GetActiveUserCount() int {
	if m.topicManager == nil {
		return 0
	}
	return m.topicManager.GetActiveUserCount()
}

// GetAllMappings delegates to the internal topic manager
func (m *Manager) GetAllMappings() map[string]*UserTopicMapping {
	if m.topicManager == nil {
		return make(map[string]*UserTopicMapping)
	}
	return m.topicManager.GetAllMappings()
}

// Close stops the manager and cleans up resources
func (m *Manager) Close() error {
	m.Stop()
	if m.topicManager != nil {
		return m.topicManager.Close()
	}
	return nil
}
