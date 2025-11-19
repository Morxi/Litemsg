package nats

import (
	"crypto/ed25519"
	"encoding/hex"
	"fmt"
	"strconv"
)

// VerifyMessageSignature verifies the signature of a NATS message
func VerifyMessageSignature(msg *Message) error {
	if msg.Pubkey == "" || msg.Signature == "" {
		return fmt.Errorf("missing signature or public key")
	}

	// Decode public key
	pubkey, err := hex.DecodeString(msg.Pubkey)
	if err != nil || len(pubkey) != ed25519.PublicKeySize {
		return fmt.Errorf("invalid public key: %v", err)
	}

	// Decode signature
	signature, err := hex.DecodeString(msg.Signature)
	if err != nil || len(signature) != ed25519.SignatureSize {
		return fmt.Errorf("invalid signature: %v", err)
	}

	// Construct the message that was signed
	// Format: ID|Channel|Nickname|Content|Timestamp
	timestamp := strconv.FormatInt(msg.Timestamp.Unix(), 10)
	signedMessage := fmt.Sprintf("%s|%s|%s|%s|%s",
		msg.ID,
		msg.Channel,
		msg.Nickname,
		msg.Content,
		timestamp,
	)

	// Verify signature
	if !ed25519.Verify(pubkey, []byte(signedMessage), signature) {
		return fmt.Errorf("signature verification failed")
	}

	return nil
}
