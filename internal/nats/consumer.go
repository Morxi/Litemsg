package nats

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io/ioutil"
	"log"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/pocketbase/pocketbase/core"
)

// MessageConsumer handles durable message consumption and persistence
type MessageConsumer struct {
	app            core.App
	nc             *nats.Conn
	js             nats.JetStreamContext
	subscriptions  map[string]*nats.Subscription
	mu             sync.RWMutex
	running        bool
	stopCh         chan struct{}
	legacyMigrated bool
}

// NewMessageConsumer creates a new message consumer
func NewMessageConsumer(app core.App) *MessageConsumer {
	return &MessageConsumer{
		app:           app,
		subscriptions: make(map[string]*nats.Subscription),
		stopCh:        make(chan struct{}),
	}
}

// Connect connects to NATS server and initializes JetStream
func (mc *MessageConsumer) Connect(url string, credentialsFile string) error {
	mc.mu.Lock()
	defer mc.mu.Unlock()

	if mc.nc != nil {
		mc.nc.Close()
	}

	// Build connection options
	opts := []nats.Option{
		nats.ReconnectWait(2*time.Second),
		nats.MaxReconnects(-1),
		nats.DisconnectErrHandler(func(nc *nats.Conn, err error) {
			if err != nil {
				log.Printf("[Consumer] Disconnected: %v", err)
			}
		}),
		nats.ReconnectHandler(func(nc *nats.Conn) {
			log.Printf("[Consumer] Reconnected to %s", nc.ConnectedUrl())
		}),
	}

	// Try to use NKeys authentication if available
	if credentialsFile != "" {
		// Check if it's an NKeys seed file (single line content) or JWT file
		if seedData, err := ioutil.ReadFile(credentialsFile); err == nil {
			content := strings.TrimSpace(string(seedData))
			if content != "" && !strings.Contains(content, "-----BEGIN") {
				// This appears to be a seed file (single line, not a credential file)
				opt, err := nats.NkeyOptionFromSeed(credentialsFile)
				if err != nil {
					log.Printf("[Consumer] Failed to create NKeys option from seed file %s: %v", credentialsFile, err)
					// For seed files, don't fall back to user credentials as it won't work
					return fmt.Errorf("failed to create NKeys option: %w", err)
				} else {
					opts = append(opts, opt)
					log.Printf("[Consumer] Using NKeys authentication from seed file: %s", credentialsFile)
				}
			} else if strings.Contains(content, "-----BEGIN NATS USER JWT-----") {
				// This appears to be a traditional credential file with JWT
				opts = append(opts, nats.UserCredentials(credentialsFile))
				log.Printf("[Consumer] Using credentials file: %s", credentialsFile)
			} else if strings.HasPrefix(content, "eyJ") && len(strings.Split(content, ".")) == 3 {
				// This appears to be a JWT-only file (without NKey format)
				// We need a corresponding seed file for this to work
				seedFile := strings.TrimSuffix(credentialsFile, ".jwt") + ".nk"
				if _, err := os.Stat(seedFile); err == nil {
					opts = append(opts, nats.UserCredentials(credentialsFile, seedFile))
					log.Printf("[Consumer] Using JWT and seed files: JWT=%s, Seed=%s", credentialsFile, seedFile)
				} else {
					log.Printf("[Consumer] JWT file found but no corresponding seed file at %s", seedFile)
					return fmt.Errorf("JWT file found but no corresponding seed file")
				}
			} else {
				log.Printf("[Consumer] Unknown credentials file format for %s", credentialsFile)
				return fmt.Errorf("unknown credentials file format")
			}
		} else {
			log.Printf("[Consumer] Failed to read credentials file %s: %v", credentialsFile, err)
			return fmt.Errorf("failed to read credentials file: %w", err)
		}
	}

	nc, err := nats.Connect(url, opts...)
	if err != nil {
		return fmt.Errorf("failed to connect to NATS: %w", err)
	}

	js, err := nc.JetStream()
	if err != nil {
		nc.Close()
		return fmt.Errorf("failed to get JetStream context: %w", err)
	}

	mc.nc = nc
	mc.js = js

	log.Println("[Consumer] Successfully connected to NATS")
	return nil
}

// StartConsumer starts durable consumers for all active channels.
// The streamName and consumerName arguments are kept for backward compatibility and ignored.
func (mc *MessageConsumer) StartConsumer(_ string, _ string) error {
	mc.mu.Lock()
	defer mc.mu.Unlock()

	if mc.js == nil {
		return fmt.Errorf("JetStream not initialized")
	}

	if mc.running {
		return fmt.Errorf("consumer already running")
	}

	stopCh := make(chan struct{})
	mc.stopCh = stopCh

	records, err := mc.app.FindRecordsByFilter("channels", "active = true", "", 0, 0)
	if err != nil {
		return fmt.Errorf("failed to load channels: %w", err)
	}

	started := 0
	for _, record := range records {
		if err := mc.startChannelLocked(record, stopCh); err != nil {
			log.Printf("[Consumer] Failed to start channel '%s': %v", record.GetString("name"), err)
			continue
		}
		started++
	}

	mc.running = true
	log.Printf("[Consumer] Started consuming messages for %d channel(s)", started)
	return nil
}

// EnsureChannel ensures the given channel has an active JetStream consumer.
func (mc *MessageConsumer) EnsureChannel(channelID string) error {
	mc.mu.Lock()
	defer mc.mu.Unlock()

	if mc.js == nil {
		return fmt.Errorf("JetStream not initialized")
	}

	record, err := mc.app.FindRecordById("channels", channelID)
	if err != nil {
		return fmt.Errorf("failed to load channel '%s': %w", channelID, err)
	}

	if !record.GetBool("active") {
		return fmt.Errorf("channel '%s' is not active", channelID)
	}

	if mc.stopCh == nil {
		mc.stopCh = make(chan struct{})
	}

	if err := mc.startChannelLocked(record, mc.stopCh); err != nil {
		return err
	}

	mc.running = true
	return nil
}

// RemoveChannel stops consuming a specific channel and deletes its stream.
func (mc *MessageConsumer) RemoveChannel(channelID string) error {
	mc.mu.Lock()
	defer mc.mu.Unlock()

	if sub, ok := mc.subscriptions[channelID]; ok {
		if err := sub.Drain(); err != nil {
			log.Printf("[Consumer] Failed to drain subscription for channel '%s': %v", channelID, err)
		}
		delete(mc.subscriptions, channelID)
	}

	if mc.js == nil {
		return nil
	}

	if err := deleteStreamForChannel(mc.js, channelID); err != nil {
		return fmt.Errorf("failed to delete stream for channel %s: %w", channelID, err)
	}

	return nil
}

func (mc *MessageConsumer) pullLoop(channelID string, sub *nats.Subscription, stopCh chan struct{}) {
	for {
		select {
		case <-stopCh:
			return
		default:
		}

		msgs, err := sub.Fetch(20, nats.MaxWait(2*time.Second))
		if err != nil {
			if errors.Is(err, nats.ErrTimeout) {
				continue
			}
			if errors.Is(err, nats.ErrConnectionClosed) || errors.Is(err, nats.ErrConsumerDeleted) || errors.Is(err, nats.ErrNoResponders) {
				log.Printf("[Consumer] Stopping pull loop for channel '%s': %v", channelID, err)
				return
			}

			log.Printf("[Consumer] Fetch error for channel '%s': %v", channelID, err)
			time.Sleep(500 * time.Millisecond)
			continue
		}

		for _, msg := range msgs {
			mc.messageHandler(msg)
		}
	}
}

func (mc *MessageConsumer) startChannelLocked(record *core.Record, stopCh chan struct{}) error {
	channelID := record.Id
	if channelID == "" {
		return fmt.Errorf("channel record missing id")
	}

	if _, exists := mc.subscriptions[channelID]; exists {
		return nil
	}

	if err := mc.ensureChannelStream(channelID); err != nil {
		return err
	}

	if err := ensureConsumerForChannel(mc.js, channelID); err != nil {
		return fmt.Errorf("failed to ensure consumer for channel %s: %w", channelID, err)
	}

	streamName := channelStreamName(channelID)
	subject := channelSubject(channelID)
	consumerName := channelConsumerName(channelID)

	sub, err := mc.js.PullSubscribe(
		subject,
		consumerName,
		nats.BindStream(streamName),
	)
	if err != nil {
		return fmt.Errorf("failed to subscribe to channel %s: %w", channelID, err)
	}

	mc.subscriptions[channelID] = sub

	go mc.pullLoop(channelID, sub, stopCh)

	log.Printf("[Consumer] Channel '%s' subscribed for persistence", record.GetString("name"))
	return nil
}

func (mc *MessageConsumer) ensureChannelStream(channelID string) error {
	if err := ensureStreamForChannelWithApp(mc.js, channelID, mc.app); err != nil {
		if isSubjectsOverlapError(err) && !mc.legacyMigrated {
			log.Printf("[Consumer] Legacy stream detected, migrating data before creating stream for channel %s", channelID)
			if migrErr := mc.migrateLegacyStream(); migrErr != nil {
				return fmt.Errorf("failed to migrate legacy stream: %w", migrErr)
			}
			mc.legacyMigrated = true
			if err := ensureStreamForChannelWithApp(mc.js, channelID, mc.app); err != nil {
				return fmt.Errorf("failed to ensure stream for channel %s after migration: %w", channelID, err)
			}
		} else {
			return fmt.Errorf("failed to ensure stream for channel %s: %w", channelID, err)
		}
	}
	return nil
}

func (mc *MessageConsumer) migrateLegacyStream() error {
	if mc.js == nil {
		return fmt.Errorf("JetStream not initialized")
	}

	info, err := mc.js.StreamInfo(legacyStreamName)
	if err != nil {
		if errors.Is(err, nats.ErrStreamNotFound) {
			return nil
		}
		return err
	}

	startSeq := info.State.FirstSeq
	endSeq := info.State.LastSeq
	migrated := 0

	for seq := startSeq; seq <= endSeq; seq++ {
		msg, err := mc.js.GetMsg(legacyStreamName, seq)
		if err != nil {
			if errors.Is(err, nats.ErrMsgNotFound) {
				continue
			}
			return fmt.Errorf("failed to read legacy stream message %d: %w", seq, err)
		}

		var chatMsg Message
		if err := json.Unmarshal(msg.Data, &chatMsg); err != nil {
			log.Printf("[Consumer] Skipping legacy message %d: %v", seq, err)
			continue
		}

		if chatMsg.Channel == "" {
			continue
		}

		if err := mc.persistMessage(&chatMsg, msg.Sequence); err != nil {
			log.Printf("[Consumer] Failed to persist legacy message %s: %v", chatMsg.ID, err)
			continue
		}
		migrated++
	}

	if err := mc.js.DeleteStream(legacyStreamName); err != nil {
		return fmt.Errorf("failed to delete legacy stream: %w", err)
	}

	log.Printf("[Consumer] Migrated %d messages from legacy stream '%s'", migrated, legacyStreamName)
	return nil
}

// messageHandler processes incoming messages and persists them to PocketBase
func (mc *MessageConsumer) messageHandler(msg *nats.Msg) {
	// Parse the message
	var chatMsg Message
	if err := json.Unmarshal(msg.Data, &chatMsg); err != nil {
		log.Printf("[Consumer] Failed to unmarshal message: %v", err)
		msg.Nak()
		return
	}

	// Verify message signature
	if chatMsg.Pubkey != "" || chatMsg.Signature != "" {
		// If pubkey/signature is present, perform validation
		if err := VerifyMessageSignature(&chatMsg); err != nil {
			log.Printf("[Consumer] Message signature verification failed: %v (ID: %s, Nickname: %s)",
				err, chatMsg.ID, chatMsg.Nickname)
			msg.Ack() // Ack but don't persist - invalid signature
			return
		}
		log.Printf("[Consumer] Message signature verified successfully (ID: %s, Nickname: %s, Pubkey: %s)",
			chatMsg.ID, chatMsg.Nickname, chatMsg.Pubkey[:16]+"...")
	} else {
		// Anonymous message
		log.Printf("[Consumer] Processing anonymous message (ID: %s, Nickname: %s)", chatMsg.ID, chatMsg.Nickname)
	}

	// Get metadata
	meta, err := msg.Metadata()
	if err != nil {
		log.Printf("[Consumer] Failed to get message metadata: %v", err)
		msg.Nak()
		return
	}

	// Check if this channel should persist messages
	shouldPersist, resolvedChannel, err := mc.shouldPersistChannel(chatMsg.Channel)
	if err != nil {
		log.Printf("[Consumer] Failed to check channel config: %v", err)
		// Default to persisting on error to be safe
		shouldPersist = true
		resolvedChannel = chatMsg.Channel
	}

	if resolvedChannel != "" {
		chatMsg.Channel = resolvedChannel
	}

	if shouldPersist {
		// Store message in PocketBase
		if err := mc.persistMessage(&chatMsg, meta.Sequence.Stream); err != nil {
			log.Printf("[Consumer] Failed to persist message: %v", err)
			msg.Nak()
			return
		}
	} else {
		log.Printf("[Consumer] Message from channel '%s' not persisted (persistence disabled)", chatMsg.Channel)
	}

	// Update channel message count
	go mc.incrementChannelMessageCount(chatMsg.Channel)

	// Acknowledge the message
	if err := msg.Ack(); err != nil {
		log.Printf("[Consumer] Failed to ack message: %v", err)
		return
	}

	if shouldPersist {
		mc.deleteStreamMessage(meta)
	}
}

// persistMessage saves a message to PocketBase database
func (mc *MessageConsumer) persistMessage(msg *Message, sequence uint64) error {
	// Skip persisting update and delete notices
	if msg.Type == "update" || msg.Type == "delete" {
		log.Printf("[Consumer] Skipping persistence for %s notice (message: %s)", msg.Type, msg.ID)
		return nil
	}

	collection, err := mc.app.FindCollectionByNameOrId("channel_messages")
	if err != nil {
		return fmt.Errorf("failed to find collection: %w", err)
	}

	// Check if message already exists (idempotency)
	existingRecords, err := mc.app.FindRecordsByFilter(
		"channel_messages",
		"message_id = {:messageId}",
		"",
		1,
		0,
		map[string]interface{}{"messageId": msg.ID},
	)

	if err != nil {
		return fmt.Errorf("failed to check existing message: %w", err)
	}

	// If message already exists, skip
	if len(existingRecords) > 0 {
		log.Printf("[Consumer] Message %s already exists, skipping", msg.ID)
		return nil
	}

	// Create new record
	record := core.NewRecord(collection)
	record.Set("message_id", msg.ID)
	record.Set("channel", msg.Channel)
	record.Set("content", msg.Content)
	record.Set("timestamp", msg.Timestamp)
	record.Set("nats_sequence", sequence)
	record.Set("pubkey", msg.Pubkey)
	record.Set("signature", msg.Signature)
	record.Set("archived", false)

	// Resolve user ID from pubkey if available
	if msg.Pubkey != "" {
		users, err := mc.app.FindRecordsByFilter(
			"chat_users",
			"pubkey = {:pubkey}",
			"",
			1,
			0,
			map[string]interface{}{"pubkey": msg.Pubkey},
		)
		if err == nil && len(users) > 0 {
			record.Set("user_id", users[0].Id)
			// Don't save nickname for registered users to ensure we always fetch fresh one
		} else {
			// Fallback to nickname if user not found (shouldn't happen for verified msgs)
			record.Set("nickname", msg.Nickname)
		}
	} else {
		// Guest user - use nickname
		record.Set("nickname", msg.Nickname)
	}

	if err := mc.app.Save(record); err != nil {
		return fmt.Errorf("failed to save message: %w", err)
	}

	log.Printf("[Consumer] Persisted message %s (seq: %d, channel: %s, user: %s)",
		msg.ID, sequence, msg.Channel, msg.Nickname)

	// Check if archiving is needed
	go mc.checkAndArchive(record)

	return nil
}

// checkAndArchive checks if the message should be archived based on configuration
func (mc *MessageConsumer) checkAndArchive(record *core.Record) {
	// Get active archive configuration
	archiveConfigs, err := mc.app.FindRecordsByFilter(
		"archive_config",
		"enabled = true",
		"",
		1,
		0,
	)

	if err != nil || len(archiveConfigs) == 0 {
		return // No active archive configuration
	}

	config := archiveConfigs[0]
	archiveAfterDays := int(config.GetFloat("archive_after_days"))
	if archiveAfterDays <= 0 {
		return
	}

	// Check if message is old enough to archive
	timestamp := record.GetDateTime("timestamp")
	if timestamp.IsZero() {
		return
	}

	messageAge := time.Since(timestamp.Time())
	if messageAge < time.Duration(archiveAfterDays)*24*time.Hour {
		return
	}

	// Archive the message
	if err := mc.archiveMessage(record, config); err != nil {
		log.Printf("[Consumer] Failed to archive message %s: %v", record.GetString("message_id"), err)
	}
}

// archiveMessage archives a message to S3/WebDAV
func (mc *MessageConsumer) archiveMessage(record *core.Record, archiveConfig *core.Record) error {
	archiveType := archiveConfig.GetString("type")

	log.Printf("[Consumer] Archiving message %s to %s (placeholder - not yet implemented)",
		record.GetString("message_id"), archiveType)

	// TODO: Implement actual S3/WebDAV archiving
	// This is a placeholder for the archiving logic
	// When implemented, you would:
	// 1. Export the message to a file format (JSON, CSV, etc.)
	// 2. Upload to S3/WebDAV using the config from archiveConfig.Get("config")
	// 3. Update the record to mark it as archived
	// 4. Optionally delete from local DB to save space

	// For now, just mark as archived
	record.Set("archived", true)
	record.Set("archive_location", fmt.Sprintf("%s://archived/%s/%s",
		archiveType,
		record.GetString("channel"),
		record.GetString("message_id"),
	))

	return mc.app.Save(record)
}

// Stop stops the consumer
func (mc *MessageConsumer) Stop() {
	mc.mu.Lock()
	defer mc.mu.Unlock()

	if !mc.running {
		return
	}

	mc.running = false

	if mc.stopCh != nil {
		close(mc.stopCh)
		mc.stopCh = nil
	}

	// Unsubscribe all
	for name, sub := range mc.subscriptions {
		if err := sub.Drain(); err != nil {
			log.Printf("[Consumer] Error draining subscription %s: %v", name, err)
		}
		delete(mc.subscriptions, name)
	}

	// Close NATS connection
	if mc.nc != nil {
		mc.nc.Close()
		mc.nc = nil
		mc.js = nil
	}

	log.Println("[Consumer] Stopped")
}

// IsRunning returns whether the consumer is running
func (mc *MessageConsumer) IsRunning() bool {
	mc.mu.RLock()
	defer mc.mu.RUnlock()
	return mc.running
}

// GetStatus returns the status of all consumers
func (mc *MessageConsumer) GetStatus() map[string]interface{} {
	mc.mu.RLock()
	defer mc.mu.RUnlock()

	status := make(map[string]interface{})
	status["running"] = mc.running
	status["connected"] = mc.nc != nil && mc.nc.IsConnected()
	status["subscriptions"] = len(mc.subscriptions)

	consumerDetails := make([]map[string]interface{}, 0)
	for name := range mc.subscriptions {
		consumerDetails = append(consumerDetails, map[string]interface{}{
			"name": name,
		})
	}
	status["consumers"] = consumerDetails

	return status
}

// shouldPersistChannel checks if a channel should persist messages to database
func (mc *MessageConsumer) shouldPersistChannel(channelIdentifier string) (bool, string, error) {
	record, err := mc.findChannelRecord(channelIdentifier)
	if err != nil {
		return false, "", fmt.Errorf("failed to query channel '%s': %w", channelIdentifier, err)
	}

	if record == nil {
		log.Printf("[Consumer] Channel '%s' not found in database, skipping persistence", channelIdentifier)
		return false, "", nil
	}

	// Return channel ID instead of name for consistent storage
	return record.GetBool("persist_messages"), record.Id, nil
}

// incrementChannelMessageCount increments the message count for a channel
func (mc *MessageConsumer) incrementChannelMessageCount(channelIdentifier string) {
	record, err := mc.findChannelRecord(channelIdentifier)
	if err != nil || record == nil {
		if err != nil {
			log.Printf("[Consumer] Failed to lookup channel '%s' for stats: %v", channelIdentifier, err)
		}
		return
	}

	currentCount := int(record.GetFloat("message_count"))
	record.Set("message_count", currentCount+1)

	if err := mc.app.Save(record); err != nil {
		log.Printf("[Consumer] Failed to update message count for channel %s: %v", record.GetString("name"), err)
	}
}

func (mc *MessageConsumer) findChannelRecord(identifier string) (*core.Record, error) {
	if identifier == "" {
		return nil, nil
	}

	record, err := mc.app.FindRecordById("channels", identifier)
	if err == nil {
		if record.GetBool("active") {
			return record, nil
		}
		return nil, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	records, err := mc.app.FindRecordsByFilter(
		"channels",
		"name = {:name} && active = true",
		"",
		1,
		0,
		map[string]interface{}{"name": identifier},
	)
	if err != nil {
		return nil, err
	}
	if len(records) > 0 {
		return records[0], nil
	}

	return nil, nil
}

func (mc *MessageConsumer) deleteStreamMessage(meta *nats.MsgMetadata) {
	if meta == nil || meta.Sequence.Stream == 0 || meta.Stream == "" {
		return
	}

	mc.mu.RLock()
	js := mc.js
	mc.mu.RUnlock()

	if js == nil {
		return
	}

	if err := js.DeleteMsg(meta.Stream, meta.Sequence.Stream); err != nil && !errors.Is(err, nats.ErrMsgNotFound) {
		log.Printf("[Consumer] Failed to delete message %d from stream %s: %v", meta.Sequence.Stream, meta.Stream, err)
	}
}
