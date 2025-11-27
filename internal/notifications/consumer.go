package notifications

import (
	"encoding/json"
	"io/ioutil"
	"log"
	"strings"
	"time"

	"github.com/nats-io/nats.go"
)

// Message matches the structure of NATS messages
type Message struct {
	ID        string    `json:"id"`
	Channel   string    `json:"channel"`
	Nickname  string    `json:"nickname"`
	Content   string    `json:"content"`
	Timestamp time.Time `json:"timestamp"`
	Pubkey    string    `json:"pubkey,omitempty"`
	Signature string    `json:"signature,omitempty"`
	Type      string    `json:"type,omitempty"` // "message", "update", "delete"
}

func (m *Manager) StartConsumer(natsURL string, credentialsFile string) error {
	// Build connection options
	opts := []nats.Option{}

	// Try to use NKeys authentication if available
	if credentialsFile != "" {
		// Check if it's an NKeys seed file (single line content)
		if seedData, err := ioutil.ReadFile(credentialsFile); err == nil {
			content := strings.TrimSpace(string(seedData))
			
			if strings.HasSuffix(credentialsFile, ".jwt") {
				// JWT file - infer seed file
				seedFile := strings.TrimSuffix(credentialsFile, ".jwt") + ".nk"
				opts = append(opts, nats.UserCredentials(credentialsFile, seedFile))
				log.Printf("[Notifications] Using JWT credentials: %s, %s", credentialsFile, seedFile)
			} else if content != "" && !strings.Contains(content, "-----BEGIN") {
				// This appears to be a seed file (single line, not a credential file)
				opt, err := nats.NkeyOptionFromSeed(credentialsFile)
				if err != nil {
					log.Printf("[Notifications] Failed to create NKeys option from seed file %s: %v", credentialsFile, err)
					// For seed files, don't fall back to user credentials as it won't work
					return err
				} else {
					opts = append(opts, opt)
					log.Printf("[Notifications] Using NKeys authentication from seed file: %s", credentialsFile)
				}
			} else {
				// Traditional credential file with JWT
				opts = append(opts, nats.UserCredentials(credentialsFile))
				log.Printf("[Notifications] Using credentials file: %s", credentialsFile)
			}
		} else {
			log.Printf("[Notifications] Failed to read credentials file %s: %v", credentialsFile, err)
			return err
		}
	}

	nc, err := nats.Connect(natsURL, opts...)
	if err != nil {
		return err
	}

	// Subscribe to all chat messages using new naming convention
	// Subject: public-channel.* and conversation.*
	_, err = nc.Subscribe("public-channel.*", func(msg *nats.Msg) {
		var chatMsg Message
		if err := json.Unmarshal(msg.Data, &chatMsg); err != nil {
			log.Printf("Error unmarshalling message for push: %v", err)
			return
		}

		// Ignore system messages or deletions if desired
		if chatMsg.Type == "delete" {
			return
		}

		// Process the message for push notification
		m.processMessageForPush(chatMsg)
	})

	// Also subscribe to conversation messages (DMs, private conversations)
	_, err = nc.Subscribe("conversation.*", func(msg *nats.Msg) {
		var chatMsg Message
		if err := json.Unmarshal(msg.Data, &chatMsg); err != nil {
			log.Printf("Error unmarshalling message for push: %v", err)
			return
		}

		// Ignore system messages or deletions if desired
		if chatMsg.Type == "delete" {
			return
		}

		// Process the message for push notification
		m.processMessageForPush(chatMsg)
	})

	if err != nil {
		return err
	}

	log.Println("Push Notification Consumer started")
	return nil
}

// processMessageForPush processes a chat message for push notification delivery
func (m *Manager) processMessageForPush(chatMsg Message) {
	// Construct notification payload
	payload := map[string]string{
		"title":   chatMsg.Nickname,
		"body":    chatMsg.Content,
		"icon":    "/vite.svg",
		"url":     "/", // TODO: Deep link to channel
		"channel": chatMsg.Channel,
	}
	payloadBytes, _ := json.Marshal(payload)

	// Send push notification to subscribers of this channel
	m.SendToChannel(chatMsg.Channel, string(payloadBytes))
}
