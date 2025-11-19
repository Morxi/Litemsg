package nats

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"time"

	"github.com/pocketbase/pocketbase/core"
)

// Archiver interface defines methods for archiving messages
type Archiver interface {
	Archive(ctx context.Context, message *ArchivedMessage) error
	Retrieve(ctx context.Context, messageID string) (*ArchivedMessage, error)
	Delete(ctx context.Context, messageID string) error
}

// ArchivedMessage represents a message to be archived
type ArchivedMessage struct {
	MessageID   string    `json:"message_id"`
	Channel     string    `json:"channel"`
	Nickname    string    `json:"nickname"`
	Content     string    `json:"content"`
	Timestamp   time.Time `json:"timestamp"`
	NatsSeq     uint64    `json:"nats_sequence"`
	ArchivedAt  time.Time `json:"archived_at"`
	OriginalLoc string    `json:"original_location"`
}

// S3Config holds S3 configuration
type S3Config struct {
	Endpoint        string `json:"endpoint"`
	Region          string `json:"region"`
	Bucket          string `json:"bucket"`
	AccessKeyID     string `json:"access_key_id"`
	SecretAccessKey string `json:"secret_access_key"`
	UseSSL          bool   `json:"use_ssl"`
	PathPrefix      string `json:"path_prefix"` // Optional prefix for all keys
}

// WebDAVConfig holds WebDAV configuration
type WebDAVConfig struct {
	URL        string `json:"url"`
	Username   string `json:"username"`
	Password   string `json:"password"`
	PathPrefix string `json:"path_prefix"` // Optional prefix for all paths
}

// S3Archiver implements Archiver for S3-compatible storage
type S3Archiver struct {
	config S3Config
	// client *s3.Client // TODO: Add AWS SDK dependency
}

// NewS3Archiver creates a new S3 archiver
func NewS3Archiver(config S3Config) (*S3Archiver, error) {
	// TODO: Initialize S3 client when AWS SDK is added
	// For now, just validate config
	if config.Bucket == "" {
		return nil, fmt.Errorf("S3 bucket is required")
	}

	return &S3Archiver{
		config: config,
	}, nil
}

// Archive uploads a message to S3
func (s *S3Archiver) Archive(ctx context.Context, message *ArchivedMessage) error {
	// Generate S3 key
	key := s.generateKey(message)

	// Marshal message to JSON
	data, err := json.Marshal(message)
	if err != nil {
		return fmt.Errorf("failed to marshal message: %w", err)
	}

	// TODO: Upload to S3 using AWS SDK
	// Example code (requires AWS SDK):
	// _, err = s.client.PutObject(ctx, &s3.PutObjectInput{
	//     Bucket: aws.String(s.config.Bucket),
	//     Key:    aws.String(key),
	//     Body:   bytes.NewReader(data),
	//     ContentType: aws.String("application/json"),
	// })

	log.Printf("[S3Archiver] Would archive message %s to s3://%s/%s (size: %d bytes)",
		message.MessageID, s.config.Bucket, key, len(data))

	// Placeholder: Just log for now
	return nil
}

// Retrieve downloads a message from S3
func (s *S3Archiver) Retrieve(ctx context.Context, messageID string) (*ArchivedMessage, error) {
	// TODO: Implement S3 retrieval
	log.Printf("[S3Archiver] Would retrieve message %s from S3", messageID)
	return nil, fmt.Errorf("S3 retrieval not yet implemented")
}

// Delete removes a message from S3
func (s *S3Archiver) Delete(ctx context.Context, messageID string) error {
	// TODO: Implement S3 deletion
	log.Printf("[S3Archiver] Would delete message %s from S3", messageID)
	return nil
}

// generateKey generates an S3 key for a message
func (s *S3Archiver) generateKey(message *ArchivedMessage) string {
	// Organize by date and channel for easier browsing
	date := message.Timestamp.Format("2006/01/02")
	prefix := s.config.PathPrefix
	if prefix != "" && prefix[len(prefix)-1] != '/' {
		prefix += "/"
	}
	return fmt.Sprintf("%smessages/%s/%s/%s.json",
		prefix, message.Channel, date, message.MessageID)
}

// WebDAVArchiver implements Archiver for WebDAV storage
type WebDAVArchiver struct {
	config WebDAVConfig
	// client *gowebdav.Client // TODO: Add WebDAV client dependency
}

// NewWebDAVArchiver creates a new WebDAV archiver
func NewWebDAVArchiver(config WebDAVConfig) (*WebDAVArchiver, error) {
	// TODO: Initialize WebDAV client when dependency is added
	if config.URL == "" {
		return nil, fmt.Errorf("WebDAV URL is required")
	}

	return &WebDAVArchiver{
		config: config,
	}, nil
}

// Archive uploads a message to WebDAV
func (w *WebDAVArchiver) Archive(ctx context.Context, message *ArchivedMessage) error {
	// Generate WebDAV path
	path := w.generatePath(message)

	// Marshal message to JSON
	data, err := json.Marshal(message)
	if err != nil {
		return fmt.Errorf("failed to marshal message: %w", err)
	}

	// TODO: Upload to WebDAV
	// Example code (requires WebDAV client):
	// err = w.client.Write(path, data, 0644)

	log.Printf("[WebDAVArchiver] Would archive message %s to %s%s (size: %d bytes)",
		message.MessageID, w.config.URL, path, len(data))

	return nil
}

// Retrieve downloads a message from WebDAV
func (w *WebDAVArchiver) Retrieve(ctx context.Context, messageID string) (*ArchivedMessage, error) {
	log.Printf("[WebDAVArchiver] Would retrieve message %s from WebDAV", messageID)
	return nil, fmt.Errorf("WebDAV retrieval not yet implemented")
}

// Delete removes a message from WebDAV
func (w *WebDAVArchiver) Delete(ctx context.Context, messageID string) error {
	log.Printf("[WebDAVArchiver] Would delete message %s from WebDAV", messageID)
	return nil
}

// generatePath generates a WebDAV path for a message
func (w *WebDAVArchiver) generatePath(message *ArchivedMessage) string {
	date := message.Timestamp.Format("2006/01/02")
	prefix := w.config.PathPrefix
	if prefix != "" && prefix[0] != '/' {
		prefix = "/" + prefix
	}
	if prefix != "" && prefix[len(prefix)-1] != '/' {
		prefix += "/"
	}
	return fmt.Sprintf("%smessages/%s/%s/%s.json",
		prefix, message.Channel, date, message.MessageID)
}

// LocalArchiver implements Archiver for local filesystem (for testing/fallback)
type LocalArchiver struct {
	basePath string
}

// NewLocalArchiver creates a new local filesystem archiver
func NewLocalArchiver(basePath string) *LocalArchiver {
	return &LocalArchiver{
		basePath: basePath,
	}
}

// Archive saves a message to local filesystem
func (l *LocalArchiver) Archive(ctx context.Context, message *ArchivedMessage) error {
	// TODO: Implement local file archiving
	log.Printf("[LocalArchiver] Would archive message %s to %s", message.MessageID, l.basePath)
	return nil
}

// Retrieve reads a message from local filesystem
func (l *LocalArchiver) Retrieve(ctx context.Context, messageID string) (*ArchivedMessage, error) {
	log.Printf("[LocalArchiver] Would retrieve message %s from local storage", messageID)
	return nil, fmt.Errorf("local retrieval not yet implemented")
}

// Delete removes a message from local filesystem
func (l *LocalArchiver) Delete(ctx context.Context, messageID string) error {
	log.Printf("[LocalArchiver] Would delete message %s from local storage", messageID)
	return nil
}

// ArchiverFactory creates an appropriate archiver based on configuration
func ArchiverFactory(config *core.Record) (Archiver, error) {
	archiveType := config.GetString("type")
	configJSON := config.GetString("config")

	switch archiveType {
	case "s3":
		var s3Config S3Config
		if err := json.Unmarshal([]byte(configJSON), &s3Config); err != nil {
			return nil, fmt.Errorf("failed to parse S3 config: %w", err)
		}
		return NewS3Archiver(s3Config)

	case "webdav":
		var webdavConfig WebDAVConfig
		if err := json.Unmarshal([]byte(configJSON), &webdavConfig); err != nil {
			return nil, fmt.Errorf("failed to parse WebDAV config: %w", err)
		}
		return NewWebDAVArchiver(webdavConfig)

	case "local":
		// Extract base path from config
		var localConfig struct {
			BasePath string `json:"base_path"`
		}
		if err := json.Unmarshal([]byte(configJSON), &localConfig); err != nil {
			return nil, fmt.Errorf("failed to parse local config: %w", err)
		}
		if localConfig.BasePath == "" {
			localConfig.BasePath = "pb_data/archived_messages"
		}
		return NewLocalArchiver(localConfig.BasePath), nil

	default:
		return nil, fmt.Errorf("unknown archive type: %s", archiveType)
	}
}

// Helper functions to suppress unused variable warnings
var (
	_ = bytes.NewReader
	_ = io.ReadAll
)

