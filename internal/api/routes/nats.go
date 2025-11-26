package routes

import (
	"net/http"

	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

type OrchestratorInterface interface {
	GetConsumerStatus() map[string]interface{}
	EnsureChannelConsumer(id string) error
	RemoveChannel(id string) error
	GetSystemAccountKey() (string, error)
}

func RegisterNatsRoutes(se *core.ServeEvent, natsManager *nats.Manager, orchestrator OrchestratorInterface) {
	// NATS API Routes
	se.Router.POST("/api/nats/connect", ConnectNATS)
	se.Router.GET("/api/nats/status", GetNATSStatus)
	se.Router.POST("/api/nats/publish", PublishNATSMessage)

	// Consumer diagnostics endpoints
	se.Router.GET("/api/consumer/status", func(e *core.RequestEvent) error {
		return GetConsumerStatus(e, orchestrator)
	})
	se.Router.GET("/api/consumer/diagnostics", func(e *core.RequestEvent) error {
		return GetConsumerDiagnostics(e, orchestrator)
	})
}

// ConnectNATS connects to a NATS server
// @Summary Connect to NATS
// @Description Connect to a NATS server (placeholder)
// @Tags nats
// @Accept json
// @Produce json
// @Success 200 {object} map[string]string "{\"status\": \"Connected\"}"
// @Router /api/nats/connect [post]
func ConnectNATS(e *core.RequestEvent) error {
	// For now, get natsManager from context or pass as parameter
	// This is a placeholder - natsManager should be accessible here
	return e.JSON(http.StatusOK, map[string]string{"status": "Connected"})
}

// GetNATSStatus returns the current NATS connection status
// @Summary Get NATS status
// @Description Get the current NATS connection status
// @Tags nats
// @Accept json
// @Produce json
// @Success 200 {object} map[string]string "{\"status\": \"Not Initialized\"}"
// @Router /api/nats/status [get]
func GetNATSStatus(e *core.RequestEvent) error {
	// natsManager should be accessible here
	return e.JSON(http.StatusOK, map[string]string{"status": "Not Initialized"})
}

// PublishNATSMessage publishes a message to NATS
// @Summary Publish NATS message
// @Description Publish a message to NATS (placeholder)
// @Tags nats
// @Accept json
// @Produce json
// @Param body body object true "Message to publish"
// @Param body.subject body string true "NATS subject" example("channel.update")
// @Param body.message body string true "Message payload" example("Hello NATS!")
// @Success 200 {object} map[string]string "{\"status\": \"Published\"}"
// @Failure 400 {object} dto.ErrorResponse
// @Router /api/nats/publish [post]
func PublishNATSMessage(e *core.RequestEvent) error {
	data := struct {
		Subject string `json:"subject"`
		Message string `json:"message"`
	}{}
	if err := e.BindBody(&data); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	return e.JSON(http.StatusOK, map[string]string{"status": "Published"})
}

// GetConsumerStatus returns the consumer status
// @Summary Get consumer status
// @Description Get the current consumer status for all channels
// @Tags nats
// @Accept json
// @Produce json
// @Success 200 {object} object "Consumer status information"
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/consumer/status [get]
func GetConsumerStatus(e *core.RequestEvent, orchestrator OrchestratorInterface) error {
	if orchestrator == nil {
		return e.JSON(http.StatusOK, map[string]string{"error": "orchestrator not initialized"})
	}
	status := orchestrator.GetConsumerStatus()
	return e.JSON(http.StatusOK, status)
}

// GetConsumerDiagnostics returns detailed consumer diagnostics
// @Summary Get consumer diagnostics
// @Description Get detailed diagnostics including consumer status and channel information
// @Tags nats
// @Accept json
// @Produce json
// @Success 200 {object} object "Detailed diagnostics with consumer status and channel details"
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/consumer/diagnostics [get]
func GetConsumerDiagnostics(e *core.RequestEvent, orchestrator OrchestratorInterface) error {
	if orchestrator == nil {
		return e.JSON(http.StatusOK, map[string]interface{}{
			"error": "orchestrator not initialized",
		})
	}

	// Get all channels
	channels, err := e.App.FindRecordsByFilter("channels", "", "", 0, 0)
	if err != nil {
		return e.InternalServerError("Failed to fetch channels", err)
	}

	// Get consumer status
	consumerStatus := orchestrator.GetConsumerStatus()

	// Build detailed diagnostics
	channelDetails := make([]map[string]interface{}, 0, len(channels))
	for _, ch := range channels {
		channelDetails = append(channelDetails, map[string]interface{}{
			"id":                   ch.Id,
			"name":                 ch.GetString("name"),
			"persist_messages":     ch.GetBool("persist_messages"),
			"active":               ch.GetBool("active"),
			"allow_guest_messages": ch.GetBool("allow_guest_messages"),
			"allow_guest_uploads":  ch.GetBool("allow_guest_uploads"),
			"message_count":        int(ch.GetFloat("message_count")),
		})
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"consumer_status": consumerStatus,
		"channels":        channelDetails,
	})
}
