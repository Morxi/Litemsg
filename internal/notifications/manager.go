package notifications

import (
	"encoding/json"
	"log"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/pocketbase/pocketbase/core"
)

type Manager struct {
	app        core.App
	privateKey string
	publicKey  string
	email      string
}

func NewManager(app core.App) (*Manager, error) {
	m := &Manager{
		app:   app,
		email: "mailto:admin@example.com", // TODO: Make configurable
	}

	if err := m.loadOrGenerateKeys(); err != nil {
		return nil, err
	}

	return m, nil
}

func (m *Manager) loadOrGenerateKeys() error {
	records, err := m.app.FindRecordsByFilter(
		"push_settings",
		"",
		"-created",
		1,
		0,
		nil,
	)

	if err == nil && len(records) > 0 {
		record := records[0]
		m.privateKey = record.GetString("private_key")
		m.publicKey = record.GetString("public_key")
		return nil
	}

	// Generate new keys
	privateKey, publicKey, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		return err
	}

	collection, err := m.app.FindCollectionByNameOrId("push_settings")
	if err != nil {
		return err
	}

	record := core.NewRecord(collection)
	record.Set("private_key", privateKey)
	record.Set("public_key", publicKey)

	if err := m.app.Save(record); err != nil {
		return err
	}

	m.privateKey = privateKey
	m.publicKey = publicKey
	log.Println("Generated and saved new VAPID keys")

	return nil
}

func (m *Manager) GetPublicKey() string {
	return m.publicKey
}

func (m *Manager) SendNotification(subscriptionJSON string, message string) error {
	s := &webpush.Subscription{}
	if err := json.Unmarshal([]byte(subscriptionJSON), s); err != nil {
		return err
	}

	// Send Notification
	resp, err := webpush.SendNotification([]byte(message), s, &webpush.Options{
		Subscriber:      m.email,
		VAPIDPublicKey:  m.publicKey,
		VAPIDPrivateKey: m.privateKey,
		TTL:             30,
	})
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	return nil
}

func (m *Manager) SendToChannel(channelId string, message string) {
	// Find all subscriptions for this channel
	// Note: This might be slow for many subscribers. In production, use a worker queue.
	subs, err := m.app.FindRecordsByFilter(
		"push_subscriptions",
		"channels ~ {:channelId}",
		"",
		0,
		0,
		map[string]interface{}{"channelId": channelId},
	)
	if err != nil {
		log.Printf("Error fetching subscriptions for channel %s: %v", channelId, err)
		return
	}

	for _, sub := range subs {
		// Construct subscription object from record
		s := &webpush.Subscription{
			Endpoint: sub.GetString("endpoint"),
			Keys: webpush.Keys{
				P256dh: sub.GetString("p256dh"),
				Auth:   sub.GetString("auth"),
			},
		}

		go func(s *webpush.Subscription, subId string) {
			resp, err := webpush.SendNotification([]byte(message), s, &webpush.Options{
				Subscriber:      m.email,
				VAPIDPublicKey:  m.publicKey,
				VAPIDPrivateKey: m.privateKey,
				TTL:             30,
			})
			if err != nil {
				log.Printf("Failed to send push to %s: %v", subId, err)
				// If 410 Gone or 404 Not Found, delete subscription
				// But webpush-go returns error, need to check if it's a response error
				return
			}
			defer resp.Body.Close()

			if resp.StatusCode == 410 || resp.StatusCode == 404 {
				// Subscription is dead, remove it
				record, err := m.app.FindRecordById("push_subscriptions", subId)
				if err == nil {
					m.app.Delete(record)
				}
			}
		}(s, sub.Id)
	}
}
