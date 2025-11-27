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
	defaultChannelMaxAge   = 10 * time.Second  // 消息10秒后过期
	defaultChannelMaxMsgs  = 100               // 每个主题保留100条消息
	defaultChannelAckWait  = 30 * time.Second
	defaultChannelMaxAck   = 1000
	// This template will be dynamically chosen based on channel type
	channelSubjectTemplate = "public-channel.%s" // Default for public channels
)

var streamNameSanitizer = regexp.MustCompile(`[^A-Z0-9_]`)

func channelSubject(channelID string) string {
	// Use new naming convention - determine subject based on channel type
	if strings.HasPrefix(channelID, "conv_") || strings.HasPrefix(channelID, "dm_") {
		return fmt.Sprintf("conversation.%s", channelID)
	} else {
		return fmt.Sprintf("public-channel.%s", channelID)
	}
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

	// WorkQueue Policy settings - 消费即删除
	maxAge := defaultChannelMaxAge
	maxMsgs := int64(defaultChannelMaxMsgs)

	// WorkQueue 策略：固定使用默认配置
	if app != nil {
		_, err := app.FindRecordById("channels", channelID)
		if err == nil {
			// 对于 WorkQueue，我们固定使用较短的保留时间
			// 消息被消费后立即删除，未消费的消息10秒后过期
			maxAge = defaultChannelMaxAge
			maxMsgs = int64(defaultChannelMaxMsgs)
			log.Printf("[Streams] Channel %s: Using WorkQueue Policy with %d max messages per subject, %v max age",
				channelID, maxMsgs, maxAge)
		}
	}

	_, err := js.AddStream(&nats.StreamConfig{
		Name:              streamName,
		Subjects:          []string{subject},
		Retention:         nats.WorkQueuePolicy, // 🚀 WorkQueue Policy - 消费即删除
		MaxMsgsPerSubject: maxMsgs,               // 每个主题保留100条消息
		Discard:           nats.DiscardOld,       // 丢弃旧消息
		Storage:           nats.FileStorage,
		MaxAge:            maxAge,                // 10秒后过期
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
		AckPolicy:     nats.AckExplicitPolicy,    // 显式确认
		DeliverPolicy: nats.DeliverAllPolicy,     // 投递所有消息
		ReplayPolicy:  nats.ReplayInstantPolicy,  // 立即重放
		MaxAckPending: defaultChannelMaxAck,
		AckWait:       defaultChannelAckWait,
		FilterSubject: channelSubject(channelID),
		MaxDeliver:    1, // 🚀 最多投递1次 - 消费即删除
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
