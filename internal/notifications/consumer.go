package notifications

import (
	"encoding/json"
	"log"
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

func (m *Manager) StartConsumer(natsURL string) error {
	nc, err := nats.Connect(natsURL)
	if err != nil {
		return err
	}

	// Subscribe to all chat messages
	// Subject: chat.*
	_, err = nc.Subscribe("chat.*", func(msg *nats.Msg) {
		var chatMsg Message
		if err := json.Unmarshal(msg.Data, &chatMsg); err != nil {
			log.Printf("Error unmarshalling message for push: %v", err)
			return
		}

		// Ignore system messages or deletions if desired
		if chatMsg.Type == "delete" {
			return
		}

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
	})

	if err != nil {
		return err
	}

	log.Println("Push Notification Consumer started")
	return nil
}
