package routes

import (
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/pocketbase/pocketbase/core"
)

type configResponse struct {
	NatsWsURL    string `json:"nats_ws_url"`
	NatsWsDomain string `json:"nats_ws_domain,omitempty"`
}

// RegisterConfigRoutes exposes configuration values required by the frontend.
func RegisterConfigRoutes(se *core.ServeEvent) {
	se.Router.GET("/api/config", func(e *core.RequestEvent) error {
		wsURL := ""
		if record, err := e.App.FindFirstRecordByData("app_config", "key", "nats_ws_url"); err == nil {
			wsURL = strings.TrimSpace(record.GetString("value"))
		}

		if wsURL == "" {
			wsURL = strings.TrimSpace(os.Getenv("NATS_WS_PUBLIC_URL"))
		}

		resp := configResponse{
			NatsWsURL: wsURL,
		}

		if wsURL != "" {
			if strings.Contains(wsURL, "://") {
				if parsed, err := url.Parse(wsURL); err == nil {
					resp.NatsWsDomain = parsed.Host
				}
			} else {
				resp.NatsWsDomain = wsURL
			}
		}

		return e.JSON(http.StatusOK, resp)
	})
}
