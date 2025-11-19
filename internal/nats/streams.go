package nats

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/nats-io/nats.go"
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

	_, err := js.AddStream(&nats.StreamConfig{
		Name:              streamName,
		Subjects:          []string{subject},
		Retention:         nats.LimitsPolicy,
		MaxMsgsPerSubject: defaultChannelMaxMsgs,
		Discard:           nats.DiscardOld,
		Storage:           nats.FileStorage,
		MaxAge:            defaultChannelMaxAge,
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
