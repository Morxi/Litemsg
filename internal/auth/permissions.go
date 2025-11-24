package auth

import (
	"github.com/pocketbase/pocketbase/core"
	"time"
)

// CachedUserPermissions holds pre-computed user permissions to avoid repeated database queries
type CachedUserPermissions struct {
	UserID      string
	IsAdmin     bool
	CanWrite    bool
	CanRead     bool
	CacheExpiry time.Time
}

// PermissionCache represents a simple in-memory cache for user permissions
type PermissionCache struct {
	cache map[string]*CachedUserPermissions
}

var globalPermissionCache = &PermissionCache{
	cache: make(map[string]*CachedUserPermissions),
}

// GetCachedPermissions retrieves cached permissions or computes them if not available
func GetCachedPermissions(e *core.RequestEvent, channelID string) (*CachedUserPermissions, error) {
	pubkey := GetAuthPubkey(e)
	if pubkey == "" {
		return nil, nil // Not authenticated
	}

	cacheKey := pubkey + ":" + channelID

	// Check cache first
	if cached, exists := globalPermissionCache.cache[cacheKey]; exists {
		if time.Now().Before(cached.CacheExpiry) {
			return cached, nil
		}
		// Cache expired, remove it
		delete(globalPermissionCache.cache, cacheKey)
	}

	// Compute permissions fresh
	permissions, err := computeUserPermissions(e, channelID)
	if err != nil {
		return nil, err
	}

	// Cache for 5 minutes
	permissions.CacheExpiry = time.Now().Add(5 * time.Minute)
	globalPermissionCache.cache[cacheKey] = permissions

	return permissions, nil
}

// computeUserPermissions calculates user permissions by querying the database
func computeUserPermissions(e *core.RequestEvent, channelID string) (*CachedUserPermissions, error) {
	pubkey := GetAuthPubkey(e)
	isAdmin := IsAdmin(e)

	permissions := &CachedUserPermissions{
		IsAdmin: isAdmin,
		CanRead: true, // Default read permission
		CanWrite: true, // Default write permission
	}

	// If admin, grant all permissions
	if isAdmin {
		return permissions, nil
	}

	// Get user ID from pubkey
	users, err := e.App.FindRecordsByFilter(
		"chat_users",
		"pubkey = {:pubkey}",
		"",
		1,
		0,
		map[string]interface{}{"pubkey": pubkey},
	)
	if err != nil {
		return nil, err
	}

	if len(users) > 0 {
		permissions.UserID = users[0].Id
	}

	// Get channel information
	channel, err := e.App.FindRecordById("channels", channelID)
	if err != nil {
		return nil, err
	}

	// Check private channel permissions
	if channel.GetBool("is_private") {
		if permissions.UserID == "" {
			permissions.CanWrite = false
			permissions.CanRead = false
			return permissions, nil
		}

		members, err := e.App.FindRecordsByFilter(
			"channel_members",
			"channel = {:channel} && user = {:user}",
			"",
			1,
			0,
			map[string]interface{}{
				"channel": channel.Id,
				"user":    permissions.UserID,
			},
		)
		if err != nil || len(members) == 0 {
			permissions.CanWrite = false
			permissions.CanRead = false
		}
	}

	// Check guest message permissions
	if !channel.GetBool("allow_guest_messages") && permissions.UserID == "" {
		permissions.CanWrite = false
	}

	return permissions, nil
}

// ClearUserCache clears the permission cache for a specific user
func ClearUserCache(pubkey string) {
	for key := range globalPermissionCache.cache {
		if len(key) > 0 && key[:len(pubkey)] == pubkey {
			delete(globalPermissionCache.cache, key)
		}
	}
}

// ClearChannelCache clears the permission cache for a specific channel
func ClearChannelCache(channelID string) {
	for key := range globalPermissionCache.cache {
		if len(key) > 0 {
			parts := splitKey(key)
			if len(parts) == 2 && parts[1] == channelID {
				delete(globalPermissionCache.cache, key)
			}
		}
	}
}

// CleanExpiredCache removes expired entries from the cache
func CleanExpiredCache() {
	now := time.Now()
	for key, cached := range globalPermissionCache.cache {
		if now.After(cached.CacheExpiry) {
			delete(globalPermissionCache.cache, key)
		}
	}
}

// Helper function to split cache key
func splitKey(key string) []string {
	// Simple split - in production, you might want more robust parsing
	for i, char := range key {
		if char == ':' {
			return []string{key[:i], key[i+1:]}
		}
	}
	return []string{key}
}