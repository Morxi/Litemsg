package routes

import (
	"crypto/ed25519"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// CustomAuthChallengeRequest represents the request for a challenge
type CustomAuthChallengeRequest struct {
	PublicKey string `json:"public_key"`
}

// CustomAuthChallengeResponse represents the response with a challenge
type CustomAuthChallengeResponse struct {
	Challenge string `json:"challenge"`
}

// CustomAuthLoginRequest represents the login request with signature
type CustomAuthLoginRequest struct {
	PublicKey string `json:"public_key"`
	Signature string `json:"signature"`
	Challenge string `json:"challenge"`
}

// CustomAuthLoginResponse represents the login response
type CustomAuthLoginResponse struct {
	Success bool                   `json:"success"`
	Message string                 `json:"message"`
	User    map[string]interface{} `json:"user"`
	Token   string                 `json:"token"`
}

// RegisterCustomAuthRoutes registers custom authentication routes
func RegisterCustomAuthRoutes(se *core.ServeEvent) {
	// 1. Get Challenge endpoint
	se.Router.POST("/api/custom-auth/challenge", func(e *core.RequestEvent) error {
		var req CustomAuthChallengeRequest
		if err := json.NewDecoder(e.Request.Body).Decode(&req); err != nil {
			return apis.NewBadRequestError("Invalid request body", err)
		}

		// Validate public key format
		if req.PublicKey == "" {
			return apis.NewBadRequestError("Public key is required", nil)
		}

		// Confirm user exists by public_key
		user, err := e.App.FindFirstRecordByData("chat_users", "pubkey", req.PublicKey)
		if err != nil {
			log.Printf("[CustomAuth] User not found for public_key: %s", req.PublicKey)
			return apis.NewNotFoundError("User not found", err)
		}


		// Generate random challenge (nonce) - using timestamp for simplicity
		challenge := fmt.Sprintf("%d", time.Now().UnixNano())

		log.Printf("[CustomAuth] Generated challenge for user %s (ID: %s)", user.GetString("nickname"), user.Id)

		return e.JSON(http.StatusOK, CustomAuthChallengeResponse{
			Challenge: challenge,
		})
	})

	// 2. Verify signature and login endpoint
	se.Router.POST("/api/custom-auth/login", func(e *core.RequestEvent) error {
		var req CustomAuthLoginRequest
		if err := json.NewDecoder(e.Request.Body).Decode(&req); err != nil {
			return apis.NewBadRequestError("Invalid request body", err)
		}

		// Validate inputs
		if req.PublicKey == "" || req.Signature == "" || req.Challenge == "" {
			return apis.NewBadRequestError("Public key, signature, and challenge are required", nil)
		}

		// Decode public key and signature from hex
		pubKeyBytes, err := hex.DecodeString(req.PublicKey)
		if err != nil {
			log.Printf("[CustomAuth] Invalid public key hex format: %v", err)
			return apis.NewBadRequestError("Invalid public key format", err)
		}

		sigBytes, err := hex.DecodeString(req.Signature)
		if err != nil {
			log.Printf("[CustomAuth] Invalid signature hex format: %v", err)
			return apis.NewBadRequestError("Invalid signature format", err)
		}

		if len(pubKeyBytes) != ed25519.PublicKeySize {
			return apis.NewBadRequestError("Invalid public key size", nil)
		}

		if len(sigBytes) != ed25519.SignatureSize {
			return apis.NewBadRequestError("Invalid signature size", nil)
		}

		// Verify the Ed25519 signature using the actual challenge
		if !ed25519.Verify(pubKeyBytes, []byte(req.Challenge), sigBytes) {
			log.Printf("[CustomAuth] Signature verification failed for public_key: %s", req.PublicKey)
			return apis.NewUnauthorizedError("Invalid signature", nil)
		}

		log.Printf("[CustomAuth] Signature verified successfully for public_key: %s", req.PublicKey)

		// Find user record
		user, err := e.App.FindFirstRecordByData("chat_users", "pubkey", req.PublicKey)
		if err != nil {
			log.Printf("[CustomAuth] User not found during login for public_key: %s", req.PublicKey)
			return apis.NewNotFoundError("User not found", err)
		}

		token,err := user.NewAuthToken()
		if err != nil {
			return apis.NewInternalServerError("[CustomAuth] Failed to generate auth token", err)
		}
		log.Printf("[CustomAuth] Generated auth token: %s", token)

		// Prepare user data
		userData := map[string]interface{}{
			"id":               user.Id,
			"nickname":         user.GetString("nickname"),
			"public_key":       user.GetString("pubkey"),
			"site_host":        user.GetString("site_host"),
			"is_admin":         user.GetBool("is_admin"),
			"avatar":           user.GetString("avatar"),
			"created":          user.GetString("created"),
			"updated":          user.GetString("updated"),
		}

		log.Printf("[CustomAuth] User authenticated successfully: %s (ID: %s)", user.GetString("nickname"), user.Id)

		return e.JSON(http.StatusOK, CustomAuthLoginResponse{
			Success: true,
			Message: "Authentication successful",
			User:    userData,
			Token:   token,
		})
	})
	
	log.Println("[CustomAuth] Registered custom authentication routes")
}