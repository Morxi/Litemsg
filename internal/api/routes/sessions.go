package routes

import (
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/session"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// Import session manager interface to avoid circular imports

// UserSession represents user session data for API responses
type UserSessionResponse struct {
	ID          string `json:"id"`
	UserID      string `json:"user_id"`
	Pubkey      string `json:"pubkey"`
	NATSChannel string `json:"nats_channel"`
	IsActive    bool   `json:"is_active"`
	CreatedAt   string `json:"created_at"`
	ExpiresAt   string `json:"expires_at"`
	LastActive  string `json:"last_active"`
}

// SessionRequest represents session creation request
type SessionRequest struct {
	UserAgent string `json:"user_agent,omitempty"`
}

// RegisterSessionRoutes registers session management routes
func RegisterSessionRoutes(se *core.ServeEvent) {
	// Create/activate a user session
	se.Router.POST("/api/auth/session", CreateSession)

	// Get current session information
	se.Router.GET("/api/auth/session", GetCurrentSession)

	// Refresh session (extend expiration)
	se.Router.POST("/api/auth/session/refresh", RefreshSession)

	// Logout/end session
	se.Router.DELETE("/api/auth/session", EndSession)

	// Get all active sessions for current user
	se.Router.GET("/api/auth/sessions", GetUserSessions)
}

// CreateSession creates or activates a user session with temporary NATS channel
// @Summary Create/activate user session
// @Description Creates a new user session with temporary NATS channel for saved messages and notifications
// @Tags sessions
// @Accept json
// @Produce json
// @Param session body SessionRequest false "Session creation data"
// @Success 200 {object} UserSessionResponse "Session created successfully"
// @Failure 400 {object} apis.ErrorResponse
// @Failure 401 {object} apis.ErrorResponse
// @Failure 500 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/auth/session [post]
func CreateSession(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Parse request body
	var req SessionRequest
	if err := e.BindBody(&req); err != nil {
		// If body is empty, that's fine - use defaults
		req.UserAgent = ""
	}

	// Get session manager from app context (set during initialization)
	sessionManagerInterface := e.Request.Context().Value("sessionManager")
	if sessionManagerInterface == nil {
		return apis.NewInternalServerError("Session manager not available", nil)
	}
	sessionManager, ok := sessionManagerInterface.(*session.SessionManager)
	if !ok {
		return apis.NewInternalServerError("Invalid session manager type", nil)
	}

	// Extract client information
	userAgent := req.UserAgent
	if userAgent == "" {
		userAgent = e.Request.Header.Get("User-Agent")
	}

	ipAddress := getRealIP(e.Request)

	// Create session
	session, err := sessionManager.CreateSession(
		user.Id,
		auth.GetAuthPubkey(e),
		userAgent,
		ipAddress,
	)
	if err != nil {
		log.Printf("[Sessions] Failed to create session for user %s: %v", user.Id, err)
		return apis.NewInternalServerError("Failed to create session", err)
	}

	// Return session data
	response := UserSessionResponse{
		ID:          session.ID,
		UserID:      session.UserID,
		Pubkey:      session.Pubkey,
		NATSChannel: session.NATSChannel,
		IsActive:    session.IsActive,
		CreatedAt:   session.CreatedAt.Format(http.TimeFormat),
		ExpiresAt:   session.ExpiresAt.Format(http.TimeFormat),
		LastActive:  session.LastActive.Format(http.TimeFormat),
	}

	return e.JSON(http.StatusOK, response)
}

// GetCurrentSession returns the current active session for the authenticated user
// @Summary Get current session
// @Description Retrieves the current active session information for the authenticated user
// @Tags sessions
// @Produce json
// @Success 200 {object} UserSessionResponse "Current session data"
// @Failure 401 {object} apis.ErrorResponse
// @Failure 404 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/auth/session [get]
func GetCurrentSession(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Get session manager
	sessionManagerInterface := e.Request.Context().Value("sessionManager")
	if sessionManagerInterface == nil {
		return apis.NewInternalServerError("Session manager not available", nil)
	}
	sessionManager, ok := sessionManagerInterface.(*session.SessionManager)
	if !ok {
		return apis.NewInternalServerError("Invalid session manager type", nil)
	}

	// Get current active session
	session, err := sessionManager.GetActiveSessionForUser(user.Id)
	if err != nil {
		return apis.NewNotFoundError("No active session found", err)
	}

	// Return session data
	response := UserSessionResponse{
		ID:          session.ID,
		UserID:      session.UserID,
		Pubkey:      session.Pubkey,
		NATSChannel: session.NATSChannel,
		IsActive:    session.IsActive,
		CreatedAt:   session.CreatedAt.Format(http.TimeFormat),
		ExpiresAt:   session.ExpiresAt.Format(http.TimeFormat),
		LastActive:  session.LastActive.Format(http.TimeFormat),
	}

	return e.JSON(http.StatusOK, response)
}

// RefreshSession extends the expiration time of the current session
// @Summary Refresh session
// @Description Extends the expiration time of the current user session by 24 hours
// @Tags sessions
// @Produce json
// @Success 200 {object} map[string]string "Session refreshed successfully"
// @Failure 401 {object} apis.ErrorResponse
// @Failure 404 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/auth/session/refresh [post]
func RefreshSession(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Get session manager
	sessionManagerInterface := e.Request.Context().Value("sessionManager")
	if sessionManagerInterface == nil {
		return apis.NewInternalServerError("Session manager not available", nil)
	}
	sessionManager, ok := sessionManagerInterface.(*session.SessionManager)
	if !ok {
		return apis.NewInternalServerError("Invalid session manager type", nil)
	}

	// Get current active session
	session, err := sessionManager.GetActiveSessionForUser(user.Id)
	if err != nil {
		return apis.NewNotFoundError("No active session found", err)
	}

	// Refresh session
	if err := sessionManager.RefreshSession(session.ID); err != nil {
		log.Printf("[Sessions] Failed to refresh session %s: %v", session.ID, err)
		return apis.NewInternalServerError("Failed to refresh session", err)
	}

	return e.JSON(http.StatusOK, map[string]string{
		"message":   "Session refreshed successfully",
		"session_id": session.ID,
		"expires_at": session.ExpiresAt.Format(http.TimeFormat),
	})
}

// EndSession terminates the current user session
// @Summary End session
// @Description Terminates the current user session and cleans up its NATS channel
// @Tags sessions
// @Produce json
// @Success 200 {object} map[string]string "Session terminated successfully"
// @Failure 401 {object} apis.ErrorResponse
// @Failure 404 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/auth/session [delete]
func EndSession(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Get session manager
	sessionManagerInterface := e.Request.Context().Value("sessionManager")
	if sessionManagerInterface == nil {
		return apis.NewInternalServerError("Session manager not available", nil)
	}
	sessionManager, ok := sessionManagerInterface.(*session.SessionManager)
	if !ok {
		return apis.NewInternalServerError("Invalid session manager type", nil)
	}

	// Get current active session
	session, err := sessionManager.GetActiveSessionForUser(user.Id)
	if err != nil {
		return apis.NewNotFoundError("No active session found", err)
	}

	// Deactivate session
	if err := sessionManager.DeactivateSession(session.ID); err != nil {
		log.Printf("[Sessions] Failed to deactivate session %s: %v", session.ID, err)
		return apis.NewInternalServerError("Failed to end session", err)
	}

	return e.JSON(http.StatusOK, map[string]string{
		"message":   "Session terminated successfully",
		"session_id": session.ID,
	})
}

// GetUserSessions returns all active sessions for the authenticated user
// @Summary Get user sessions
// @Description Retrieves all active sessions for the authenticated user
// @Tags sessions
// @Produce json
// @Success 200 {array} UserSessionResponse "List of active sessions"
// @Failure 401 {object} apis.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/auth/sessions [get]
func GetUserSessions(e *core.RequestEvent) error {
	// Verify authentication
	user, err := auth.VerifyRequest(e.App, e.Request)
	if err != nil {
		return err
	}

	// Query database for user's sessions
	records, err := e.App.FindRecordsByFilter(
		"user_sessions",
		"user_id = {:user_id} AND is_active = {:active} AND expires_at > {:now}",
		"-last_active",
		0, 0,
		map[string]interface{}{
			"user_id": user.Id,
			"active":  true,
			"now":     time.Now(),
		},
	)
	if err != nil {
		return apis.NewInternalServerError("Failed to fetch sessions", err)
	}

	// Convert to response format
	sessions := make([]UserSessionResponse, len(records))
	for i, record := range records {
		sessions[i] = UserSessionResponse{
			ID:          record.GetString("id"),
			UserID:      record.GetString("user_id"),
			Pubkey:      record.GetString("pubkey"),
			NATSChannel: record.GetString("nats_channel"),
			IsActive:    record.GetBool("is_active"),
			CreatedAt:   record.GetDateTime("created").Time().Format(http.TimeFormat),
			ExpiresAt:   record.GetDateTime("expires_at").Time().Format(http.TimeFormat),
			LastActive:  record.GetDateTime("last_active").Time().Format(http.TimeFormat),
		}
	}

	return e.JSON(http.StatusOK, sessions)
}

// Helper functions

// SessionManager interface to avoid import cycles
type SessionManager interface {
	CreateSession(userID, pubkey, userAgent, ipAddress string) (*SessionData, error)
	GetSession(sessionID string) (*SessionData, error)
	GetActiveSessionForUser(userID string) (*SessionData, error)
	RefreshSession(sessionID string) error
	DeactivateSession(sessionID string) error
}

// SessionData represents session data for API compatibility
type SessionData struct {
	ID          string
	UserID      string
	Pubkey      string
	NATSChannel string
	IsActive    bool
	CreatedAt   string
	ExpiresAt   string
	LastActive  string
	UserAgent   string
	IPAddress   string
}

// getRealIP extracts the real client IP address from request headers
func getRealIP(r *http.Request) string {
	// Check X-Forwarded-For header
	xff := r.Header.Get("X-Forwarded-For")
	if xff != "" {
		// X-Forwarded-For can contain multiple IPs, take the first one
		ips := strings.Split(xff, ",")
		if len(ips) > 0 {
			return strings.TrimSpace(ips[0])
		}
	}

	// Check X-Real-IP header
	xri := r.Header.Get("X-Real-IP")
	if xri != "" {
		return xri
	}

	// Check X-Forwarded header
	xf := r.Header.Get("X-Forwarded")
	if xf != "" {
		return xf
	}

	// Fallback to RemoteAddr
	return r.RemoteAddr
}