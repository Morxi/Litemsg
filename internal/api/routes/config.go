package routes

import (
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/pocketbase/pocketbase/core"
)

type configResponse struct {
	NatsWsURL        string `json:"nats_ws_url"`
	NatsWsDomain     string `json:"nats_ws_domain,omitempty"`
	AllowAutoRegister bool `json:"allow_auto_register"`
	SiteName         string `json:"site_name"`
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

		// Get auto-register configuration
		allowAutoRegister := false
		if record, err := e.App.FindFirstRecordByData("app_config", "key", "allow_auto_register"); err == nil {
			value := strings.ToLower(strings.TrimSpace(record.GetString("value")))
			allowAutoRegister = value == "true" || value == "1" || value == "yes"
		}

		// Get site name
		siteName := "litmsg.local"
		if record, err := e.App.FindFirstRecordByData("app_config", "key", "site_name"); err == nil {
			siteName = strings.TrimSpace(record.GetString("value"))
		}

		resp := configResponse{
			NatsWsURL:         wsURL,
			AllowAutoRegister: allowAutoRegister,
			SiteName:          siteName,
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
