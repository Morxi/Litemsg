package dto

// ConnectNATSRequest represents the request to connect to NATS
type ConnectNATSRequest struct {
	URL string `json:"url" example:"nats://localhost:4222"`
}

// NATSStatusResponse represents the NATS connection status
type NATSStatusResponse struct {
	Status string `json:"status" example:"Connected"`
}

// PublishNATSRequest represents the request to publish a message to NATS
type PublishNATSRequest struct {
	Subject string `json:"subject" binding:"required" example:"channel.general"`
	Message string `json:"message" binding:"required" example:"Hello NATS"`
}

// PublishNATSResponse represents the response after publishing to NATS
type PublishNATSResponse struct {
	Status string `json:"status" example:"Published"`
}

// ConsumerStatus represents the consumer status
type ConsumerStatus struct {
	Status      string `json:"status" example:"running"`
	Processed   int64  `json:"processed" example:"42"`
	Errors      int64  `json:"errors" example:"0"`
	LastMessage string `json:"last_message" example:"2025-01-01T12:00:00Z"`
}

// ConsumerDiagnostics represents detailed diagnostics
type ConsumerDiagnostics struct {
	ConsumerStatus map[string]interface{} `json:"consumer_status"`
	Channels       []ChannelDetails       `json:"channels"`
}

// ChannelDetails represents channel diagnostic details
type ChannelDetails struct {
	ID                string `json:"id" example:"channel_123"`
	Name              string `json:"name" example:"general"`
	PersistMessages   bool   `json:"persist_messages" example:"true"`
	Active            bool   `json:"active" example:"true"`
	AllowGuestMessages bool  `json:"allow_guest_messages" example:"true"`
	AllowGuestUploads  bool  `json:"allow_guest_uploads" example:"true"`
	MessageCount      int    `json:"message_count" example:"42"`
}
