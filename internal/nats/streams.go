package nats

import (
	"errors"
	"fmt"
	"log"
	"regexp"
	"strings"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/pocketbase/pocketbase/core"
)

const (
	channelStreamPrefix    = "CHAT_"
	channelConsumerPrefix  = "chat_persister_"
	legacyStreamName       = "CHAT_MESSAGES"
	defaultChannelMaxAge   = 7 * 24 * time.Hour
	defaultChannelMaxMsgs  = 1000
	defaultChannelAckWait  = 30 * time.Second
	defaultChannelMaxAck   = 1000
	channelSubjectTemplate = "chat.%s"
)

var streamNameSanitizer = regexp.MustCompile(`[^A-Z0-9_]`)

func channelSubject(channelID string) string {
	return fmt.Sprintf(channelSubjectTemplate, channelID)
}

func channelStreamName(channelID string) string {
	return channelStreamPrefix + sanitizeIdentifier(channelID)
}

func channelConsumerName(channelID string) string {
	return channelConsumerPrefix + strings.ToLower(sanitizeIdentifier(channelID))
}

func sanitizeIdentifier(value string) string {
	upper := strings.ToUpper(value)
	return streamNameSanitizer.ReplaceAllString(upper, "_")
}

func ensureStreamForChannel(js nats.JetStreamContext, channelID string) error {
	return ensureStreamForChannelWithApp(js, channelID, nil)
}

func ensureStreamForChannelWithApp(js nats.JetStreamContext, channelID string, app core.App) error {
	if js == nil {
		return errors.New("jetstream context not initialized")
	}

	streamName := channelStreamName(channelID)
	subject := channelSubject(channelID)

	if _, err := js.StreamInfo(streamName); err == nil {
		return nil
	} else if !errors.Is(err, nats.ErrStreamNotFound) {
		return err
	}

	// Default retention settings
	maxAge := defaultChannelMaxAge
	maxMsgs := int64(defaultChannelMaxMsgs)

	// Fetch channel-specific retention settings from DB if app is provided
	if app != nil {
		record, err := app.FindRecordById("channels", channelID)
		if err == nil {
			// Get max_age_days from channel
			if maxAgeDays := record.GetInt("max_age_days"); maxAgeDays > 0 {
				maxAge = time.Duration(maxAgeDays) * 24 * time.Hour
				log.Printf("[Streams] Channel %s: Using retention time of %d days", channelID, maxAgeDays)
			}
			// Get max_msgs from channel
			if maxMsgsFromDB := record.GetInt("max_msgs"); maxMsgsFromDB > 0 {
				maxMsgs = int64(maxMsgsFromDB)
				log.Printf("[Streams] Channel %s: Using max messages of %d", channelID, maxMsgs)
			}
		}
	}

	_, err := js.AddStream(&nats.StreamConfig{
		Name:              streamName,
		Subjects:          []string{subject},
		Retention:         nats.LimitsPolicy,
		MaxMsgsPerSubject: maxMsgs,
		Discard:           nats.DiscardOld,
		Storage:           nats.FileStorage,
		MaxAge:            maxAge,
	})
	return err
}

func ensureConsumerForChannel(js nats.JetStreamContext, channelID string) error {
	if js == nil {
		return errors.New("jetstream context not initialized")
	}

	streamName := channelStreamName(channelID)
	consumerName := channelConsumerName(channelID)

	if _, err := js.ConsumerInfo(streamName, consumerName); err == nil {
		return nil
	} else if !errors.Is(err, nats.ErrConsumerNotFound) {
		return err
	}

	_, err := js.AddConsumer(streamName, &nats.ConsumerConfig{
		Durable:       consumerName,
		AckPolicy:     nats.AckExplicitPolicy,
		DeliverPolicy: nats.DeliverAllPolicy,
		ReplayPolicy:  nats.ReplayInstantPolicy,
		MaxAckPending: defaultChannelMaxAck,
		AckWait:       defaultChannelAckWait,
		FilterSubject: channelSubject(channelID),
	})
	return err
}

func deleteStreamForChannel(js nats.JetStreamContext, channelID string) error {
	if js == nil {
		return errors.New("jetstream context not initialized")
	}

	streamName := channelStreamName(channelID)
	if err := js.DeleteStream(streamName); err != nil {
		if errors.Is(err, nats.ErrStreamNotFound) {
			return nil
		}
		return err
	}
	return nil
}

func isSubjectsOverlapError(err error) bool {
	if err == nil {
		return false
	}
	return strings.Contains(err.Error(), "subjects overlap")
}
