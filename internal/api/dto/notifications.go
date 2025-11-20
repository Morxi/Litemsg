package dto

type SubscriptionRequest struct {
	Endpoint string `json:"endpoint"`
	Keys     Keys   `json:"keys"`
	Channel  string `json:"channel"` // Channel ID or Name to subscribe to
}

type Keys struct {
	P256dh string `json:"p256dh"`
	Auth   string `json:"auth"`
}

type UnsubscribeRequest struct {
	Endpoint string `json:"endpoint"`
	Channel  string `json:"channel"` // Optional: if empty, unsubscribe from all? Or just specific channel.
}
