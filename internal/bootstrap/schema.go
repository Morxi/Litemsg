package bootstrap

import (
	"bufio"
	"log"
	"os"
	"strconv"
	"strings"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

// getDefaultConfig reads configuration from init_config.env file,
// falls back to environment variable, then to default value
func getDefaultConfig(key, defaultValue string) string {
	// First try to read from init_config.env file
	if file, err := os.Open("init_config.env"); err == nil {
		defer file.Close()
		scanner := bufio.NewScanner(file)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			parts := strings.SplitN(line, "=", 2)
			if len(parts) == 2 && strings.TrimSpace(parts[0]) == key {
				return strings.TrimSpace(parts[1])
			}
		}
	}

	// Fallback to environment variable
	if envValue := os.Getenv(key); envValue != "" {
		return envValue
	}

	// Final fallback to default value
	return defaultValue
}

func EnsureCollections(app core.App) error {
	// 1. nats_instances
	instanceCollection, err := app.FindCollectionByNameOrId("nats_instances")
	if err != nil {
		// Create if not exists
		instanceCollection = core.NewBaseCollection("nats_instances")
		instanceCollection.Fields.Add(
			&core.TextField{Name: "name", Required: true},
			&core.TextField{Name: "host", Required: true},
			&core.NumberField{Name: "port", Required: true},
			&core.NumberField{Name: "http_port"},
			&core.NumberField{Name: "ws_port"},
			&core.BoolField{Name: "enable_jetstream"},
			&core.TextField{Name: "store_dir"},
			&core.BoolField{Name: "enabled"},
			&core.BoolField{Name: "enable_nkeys_auth"},                    // Enable NKeys authentication
			&core.TextField{Name: "operator_key_file"},                    // Operator NKey file path
			&core.TextField{Name: "system_account_key_file"},             // System account NKey file path
			&core.TextField{Name: "system_user_key_file"},                 // System user NKey file path
			&core.TextField{Name: "accounts_jwt_dir"},                     // Account JWT directory
			&core.TextField{Name: "nkeys_dir"},                           // NKeys directory
			&core.BoolField{Name: "allow_operator_account_update"},       // Allow operator account updates
			&core.BoolField{Name: "auto_resolve_nkeys"},                   // Auto-resolve NKeys from JWTs
			&core.BoolField{Name: "generate_default_keys"},                // Generate default keys if missing
			&core.NumberField{Name: "nkeys_auth_timeout"},                 // NKeys auth timeout in seconds
			&core.BoolField{Name: "allow_anonymous"},                      // Allow anonymous access
			&core.TextField{Name: "auth_jwt_file"},                        // Authorization JWT file
			&core.BoolField{Name: "enable_authz"},                         // Enable authorization
			&core.TextField{Name: "default_user_permissions"},             // Default user permissions
			&core.BoolField{Name: "enable_nkeys_logging"},                 // Enable NKeys auth logging
			&core.BoolField{Name: "log_auth_failures"},                    // Log authentication failures
			&core.BoolField{Name: "log_auth_success"},                     // Log successful authentications
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		if err := app.Save(instanceCollection); err != nil {
			return err
		}
		log.Println("Created collection: nats_instances")
	} else {
		// Update existing collection if "enabled" or "ws_port" fields are missing
		needsUpdate := false
		if instanceCollection.Fields.GetByName("enabled") == nil {
			instanceCollection.Fields.Add(&core.BoolField{Name: "enabled"})
			needsUpdate = true
		}
		if instanceCollection.Fields.GetByName("ws_port") == nil {
			instanceCollection.Fields.Add(&core.NumberField{Name: "ws_port"})
			needsUpdate = true
		}
		if needsUpdate {
			if err := app.Save(instanceCollection); err != nil {
				return err
			}
			log.Println("Updated collection: nats_instances (added 'enabled' and/or 'ws_port' fields)")
		}

		// Update existing nats_instances records to set default ws_port if missing
		existingInstances, err := app.FindRecordsByFilter("nats_instances", "", "", 0, 0)
		if err == nil {
			for _, instance := range existingInstances {
				if instance.GetInt("ws_port") == 0 {
					instance.Set("ws_port", 8223) // Default WebSocket port
					if err := app.Save(instance); err != nil {
						log.Printf("Failed to update existing nats instance %s: %v", instance.Id, err)
					}
				}
			}
		}
	}

	// 2. nats_streams (for JetStream streams)
	streamCollection, err := app.FindCollectionByNameOrId("nats_streams")
	if err != nil {
		streamCollection = core.NewBaseCollection("nats_streams")
		streamCollection.Fields.Add(
			&core.RelationField{
				Name:          "instance",
				CollectionId:  instanceCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      true,
			},
			&core.TextField{Name: "name", Required: true},
			&core.JSONField{Name: "subjects", MaxSize: 1024}, // Array of strings
			&core.SelectField{
				Name:      "storage",
				Values:    []string{"File", "Memory"},
				MaxSelect: 1,
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		if err := app.Save(streamCollection); err != nil {
			return err
		}
		log.Println("Created collection: nats_streams")
	}

	// 3. channels (for room/channel management)
	channelCollection, err := app.FindCollectionByNameOrId("channels")
	if err != nil {
		// Get chat_users collection for the created_by relation
		chatUserCollection, chatErr := app.FindCollectionByNameOrId("chat_users")
		if chatErr != nil {
			// If chat_users doesn't exist, create it first
			chatUserCollection = core.NewBaseCollection("chat_users")
			chatUserCollection.Fields.Add(
				&core.TextField{Name: "nickname", Required: true},
				&core.TextField{Name: "pubkey", Required: true}, // Ed25519 public key (hex encoded)
				&core.TextField{Name: "site_host"},              // Site host for federated identity (e.g., "example.com")
				&core.BoolField{Name: "is_admin"},               // Administrator flag
				&core.TextField{Name: "avatar"},                 // Avatar URL or identifier
				&core.AutodateField{Name: "created", OnCreate: true},
				&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
			)

			// Add unique index for public key and composite index for federated users
			chatUserCollection.Indexes = []string{
				"CREATE UNIQUE INDEX idx_chat_users_pubkey ON chat_users (pubkey)",
				"CREATE UNIQUE INDEX idx_chat_users_nickname_site ON chat_users (nickname, site_host)",
			}

			if err := app.Save(chatUserCollection); err != nil {
				return err
			}
			log.Println("Created collection: chat_users (pre-creation for channels)")
		}

		channelCollection = core.NewBaseCollection("channels")
		channelCollection.Fields.Add(
			&core.TextField{Name: "name", Required: true},
			&core.TextField{Name: "description"},
			&core.SelectField{
				Name:      "type",
				Values:    []string{"public", "private_message", "owner", "group"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.BoolField{Name: "persist_messages"},     // Whether to persist messages to DB
			&core.BoolField{Name: "active"},               // Whether channel is active
			&core.NumberField{Name: "message_count"},      // Total messages sent
			&core.NumberField{Name: "max_age_days"},       // Max age for non-persistent channels (days)
			&core.NumberField{Name: "max_msgs"},           // Max messages for non-persistent channels
			&core.NumberField{Name: "max_members"},        // Maximum members (2 for DM)
			&core.BoolField{Name: "allow_guest_messages"}, // Whether guests can send messages
			&core.BoolField{Name: "allow_guest_uploads"},  // Whether guests can upload files
			&core.BoolField{Name: "is_private"},           // Whether channel is private (not listed for guests/non-members)
			&core.BoolField{Name: "require_auth_to_send"}, // Whether authentication is required to send messages
			&core.SelectField{                         // Who can send messages
				Name:      "allowed_senders",
				Values:    []string{"all", "members", "admins", "owners"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.RelationField{                           // Add created_by field
				Name:          "created_by",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      false,
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance
		channelCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_channels_name_creator ON channels (name, created_by)",
			"CREATE INDEX idx_channels_type ON channels (type)",
			"CREATE INDEX idx_channels_is_private ON channels (is_private)",
			"CREATE INDEX idx_channels_updated ON channels (updated)",
		}

		if err := app.Save(channelCollection); err != nil {
			return err
		}
		log.Println("Created collection: channels")
    } else {
        // Update existing collection to add new fields if missing
        needsUpdate := false
		if channelCollection.Fields.GetByName("type") == nil {
			channelCollection.Fields.Add(&core.SelectField{
				Name:      "type",
				Values:    []string{"public", "private_message", "owner"},
				MaxSelect: 1,
				Required:  true,
			})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("created_by") == nil {
			chatUserCollection, _ := app.FindCollectionByNameOrId("chat_users")
			channelCollection.Fields.Add(&core.RelationField{
				Name:          "created_by",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      false,
			})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("max_age_days") == nil {
			channelCollection.Fields.Add(&core.NumberField{Name: "max_age_days"})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("max_msgs") == nil {
			channelCollection.Fields.Add(&core.NumberField{Name: "max_msgs"})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("max_members") == nil {
			channelCollection.Fields.Add(&core.NumberField{Name: "max_members"})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("allow_guest_messages") == nil {
			channelCollection.Fields.Add(&core.BoolField{Name: "allow_guest_messages"})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("allow_guest_uploads") == nil {
			channelCollection.Fields.Add(&core.BoolField{Name: "allow_guest_uploads"})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("is_private") == nil {
			channelCollection.Fields.Add(&core.BoolField{Name: "is_private"})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("require_auth_to_send") == nil {
			channelCollection.Fields.Add(&core.BoolField{Name: "require_auth_to_send"})
			needsUpdate = true
		}
		if channelCollection.Fields.GetByName("allowed_senders") == nil {
			channelCollection.Fields.Add(&core.SelectField{
				Name:      "allowed_senders",
				Values:    []string{"all", "members", "admins", "owners"},
				MaxSelect: 1,
				Required:  true,
			})
			needsUpdate = true
		}

		// Update existing channels to ensure they have valid type values
		if needsUpdate || !strings.Contains(strings.Join(channelCollection.Fields.GetByName("type").(*core.SelectField).Values, ","), "group") || !strings.Contains(strings.Join(channelCollection.Fields.GetByName("type").(*core.SelectField).Values, ","), "private_message") {
			// Update the field values to include "group" and "private_message"
			typeField := channelCollection.Fields.GetByName("type").(*core.SelectField)
			if !strings.Contains(strings.Join(typeField.Values, ","), "group") || !strings.Contains(strings.Join(typeField.Values, ","), "private_message") {
				typeField.Values = []string{"public", "private_message", "owner", "group"}
				needsUpdate = true
			}
		}

        // Force index set for channels collection (remove incorrect unique indexes)
        desiredIndexes := []string{
            "CREATE UNIQUE INDEX idx_channels_name_creator ON channels (name, created_by)",
            "CREATE INDEX idx_channels_type ON channels (type)",
            "CREATE INDEX idx_channels_is_private ON channels (is_private)",
            "CREATE INDEX idx_channels_updated ON channels (updated)",
        }
        // Only update if differs
        if strings.Join(channelCollection.Indexes, "\n") != strings.Join(desiredIndexes, "\n") {
            channelCollection.Indexes = desiredIndexes
            needsUpdate = true
        }

		if needsUpdate {
			if err := app.Save(channelCollection); err != nil {
				return err
			}
			log.Println("Updated collection: channels (added type and other fields)")
		}

		// Set default values for existing records that don't have type field
		existingChannels, err := app.FindRecordsByFilter("channels", "", "", 0, 0)
		if err == nil {
			for _, channel := range existingChannels {
				if channel.GetString("type") == "" {
					channel.Set("type", "public") // Default to public for existing channels
					if channel.GetInt("max_members") == 0 {
						channel.Set("max_members", 1000) // Default max members
					}
					if err := app.Save(channel); err != nil {
						log.Printf("Failed to update existing channel %s: %v", channel.Id, err)
					}
				}
			}
		}
	}

	// 7. chat_users (for anonymous users with ed25519 key auth)
	chatUserCollection, err := app.FindCollectionByNameOrId("chat_users")
	if err != nil {
		chatUserCollection = core.NewBaseCollection("chat_users")
		chatUserCollection.Fields.Add(
			&core.TextField{Name: "nickname", Required: true},
			&core.TextField{Name: "pubkey", Required: true}, // Ed25519 public key (hex encoded)
			&core.TextField{Name: "site_host"},              // Site host for federated identity (e.g., "example.com")
			&core.BoolField{Name: "is_admin"},               // Administrator flag
			&core.TextField{Name: "avatar"},                 // Avatar URL or identifier
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add unique index for public key and composite index for federated users
		chatUserCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_chat_users_pubkey ON chat_users (pubkey)",
			"CREATE UNIQUE INDEX idx_chat_users_nickname_site ON chat_users (nickname, site_host)",
		}

		if err := app.Save(chatUserCollection); err != nil {
			return err
		}
		log.Println("Created collection: chat_users")
	} else {
		// Update existing collection to add avatar, site_host, and privacy fields if missing
		needsUpdate := false
		if chatUserCollection.Fields.GetByName("site_host") == nil {
			chatUserCollection.Fields.Add(&core.TextField{Name: "site_host"})
			needsUpdate = true
		}
		if chatUserCollection.Fields.GetByName("avatar") == nil {
			chatUserCollection.Fields.Add(&core.TextField{Name: "avatar"})
			needsUpdate = true
		}
		// Add privacy settings for private messages
		if chatUserCollection.Fields.GetByName("allow_private_messages") == nil {
			chatUserCollection.Fields.Add(&core.BoolField{Name: "allow_private_messages"})
			needsUpdate = true
		}
		if chatUserCollection.Fields.GetByName("allow_search_initiated_messages") == nil {
			chatUserCollection.Fields.Add(&core.BoolField{Name: "allow_search_initiated_messages"})
			needsUpdate = true
		}
		if chatUserCollection.Fields.GetByName("private_message_policy") == nil {
			chatUserCollection.Fields.Add(&core.SelectField{
				Name:      "private_message_policy",
				Values:    []string{"anyone", "contacts_only", "disabled"},
				MaxSelect: 1,
				Required:  true,
			})
			needsUpdate = true
		}

		// Check if we need to remove the unique index on nickname and add composite index
		newIndexes := []string{}
		indexChanged := false
		hasCompositeIndex := false

		for _, idx := range chatUserCollection.Indexes {
			idxLower := strings.ToLower(idx)
			if strings.Contains(idxLower, "idx_chat_users_nickname_site") {
				hasCompositeIndex = true
				newIndexes = append(newIndexes, idx)
				continue
			}
			if strings.Contains(idxLower, "idx_chat_users_nickname") && !strings.Contains(idxLower, "site") {
				// Remove legacy nickname-only unique index
				indexChanged = true
				continue
			}
			if strings.Contains(idxLower, "idx_chat_users_site") && !strings.Contains(idxLower, "nickname") {
				// Remove legacy site_host-only unique index
				indexChanged = true
				continue
			}
			newIndexes = append(newIndexes, idx)
		}

		// Add composite index if it doesn't exist
		if !hasCompositeIndex {
			newIndexes = append(newIndexes, "CREATE UNIQUE INDEX idx_chat_users_nickname_site ON chat_users (nickname, site_host)")
			indexChanged = true
		}

		if indexChanged {
			chatUserCollection.Indexes = newIndexes
			needsUpdate = true
		}

		if needsUpdate {
			if err := app.Save(chatUserCollection); err != nil {
				return err
			}
			log.Println("Updated collection: chat_users (schema updated)")
		}
	}

	// 8. channel_members (for channel memberships and roles)
	memberCollection, err := app.FindCollectionByNameOrId("channel_members")
	if err != nil {
		memberCollection = core.NewBaseCollection("channel_members")
		memberCollection.Fields.Add(
			&core.RelationField{
				Name:          "channel",
				CollectionId:  channelCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      true,
			},
			&core.RelationField{
				Name:          "user",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      true,
			},
			&core.SelectField{
				Name:      "role",
				Values:    []string{"owner", "admin", "member"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.NumberField{Name: "sort_order"}, // User's custom sort order for this channel
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add unique index to prevent duplicate memberships
		memberCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_channel_members_channel_user ON channel_members (channel, user)",
			"CREATE INDEX idx_channel_members_user_sort ON channel_members (user, sort_order)",
		}

		if err := app.Save(memberCollection); err != nil {
			return err
		}
		log.Println("Created collection: channel_members")
	} else {
		// Update existing collection to add sort_order field if missing
		needsUpdate := false
		if memberCollection.Fields.GetByName("sort_order") == nil {
			memberCollection.Fields.Add(&core.NumberField{Name: "sort_order"})
			needsUpdate = true
		}

		// Check if we need to add the sort index
		indexChanged := false
		newIndexes := []string{}
		hasSortIndex := false

		for _, idx := range memberCollection.Indexes {
			newIndexes = append(newIndexes, idx)
			if strings.Contains(idx, "idx_channel_members_user_sort") {
				hasSortIndex = true
			}
		}

		// Add sort index if it doesn't exist
		if !hasSortIndex {
			newIndexes = append(newIndexes, "CREATE INDEX idx_channel_members_user_sort ON channel_members (user, sort_order)")
			indexChanged = true
		}

		if indexChanged {
			memberCollection.Indexes = newIndexes
			needsUpdate = true
		}

		if needsUpdate {
			if err := app.Save(memberCollection); err != nil {
				return err
			}
			log.Println("Updated collection: channel_members (added sort_order field and index)")
		}
	}

	// 9. channel_invitations (for invitation links)
	inviteCollection, err := app.FindCollectionByNameOrId("channel_invitations")
	if err != nil {
		inviteCollection = core.NewBaseCollection("channel_invitations")
		inviteCollection.Fields.Add(
			&core.RelationField{
				Name:          "channel",
				CollectionId:  channelCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      true,
			},
			&core.TextField{Name: "code", Required: true}, // Unique invite code
			&core.NumberField{Name: "uses"},               // Number of times used
			&core.NumberField{Name: "max_uses"},           // Max allowed uses (0 = unlimited)
			&core.DateField{Name: "expires_at"},           // Expiration date (optional)
			&core.RelationField{
				Name:          "created_by",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      true,
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add unique index for invite code
		inviteCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_channel_invitations_code ON channel_invitations (code)",
		}

		if err := app.Save(inviteCollection); err != nil {
			return err
		}
		log.Println("Created collection: channel_invitations")
	}

	// 10. push_subscriptions (for Web Push)
	pushSubCollection, err := app.FindCollectionByNameOrId("push_subscriptions")
	if err != nil {
		pushSubCollection = core.NewBaseCollection("push_subscriptions")
		pushSubCollection.Fields.Add(
			&core.TextField{Name: "endpoint", Required: true}, // Push endpoint URL
			&core.TextField{Name: "p256dh", Required: true},   // User public key
			&core.TextField{Name: "auth", Required: true},     // User auth secret
			&core.RelationField{
				Name:         "channels",
				CollectionId: channelCollection.Id,
				MaxSelect:    100, // Allow many channels
			},
			&core.RelationField{
				Name:          "user",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      false, // Could be a guest user? No, let's require user for now or optional
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add unique index for endpoint
		pushSubCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_push_subscriptions_endpoint ON push_subscriptions (endpoint)",
		}

		if err := app.Save(pushSubCollection); err != nil {
			return err
		}
		log.Println("Created collection: push_subscriptions")
	}

	// 11. push_settings (for VAPID keys)
	pushSettingsCollection, err := app.FindCollectionByNameOrId("push_settings")
	if err != nil {
		pushSettingsCollection = core.NewBaseCollection("push_settings")
		pushSettingsCollection.Fields.Add(
			&core.TextField{Name: "private_key", Required: true},
			&core.TextField{Name: "public_key", Required: true},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		if err := app.Save(pushSettingsCollection); err != nil {
			return err
		}
		log.Println("Created collection: push_settings")
	}

	// 4. chat_attachments (for file/image attachments)
	attachmentCollection, err := app.FindCollectionByNameOrId("chat_attachments")
	if err != nil {
		attachmentCollection = core.NewBaseCollection("chat_attachments")
		attachmentCollection.Fields.Add(
			&core.TextField{Name: "filename", Required: true},
			&core.TextField{Name: "original_filename", Required: true},
			&core.NumberField{Name: "size", Required: true}, // File size in bytes
			&core.TextField{Name: "mime_type"},
			&core.FileField{
				Name:      "file",
				MaxSelect: 1,
				MaxSize:   52428800,   // 50MB max file size
				MimeTypes: []string{}, // Allow all file types
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Allow public creation (we'll enforce auth via hooks)
		attachmentCollection.CreateRule = types.Pointer("")
		attachmentCollection.ListRule = types.Pointer("")
		attachmentCollection.ViewRule = types.Pointer("")

		if err := app.Save(attachmentCollection); err != nil {
			return err
		}
		log.Println("Created collection: chat_attachments")
	} else {
		// Update existing collection to allow all file types and set rules
		needsUpdate := false
		fileField := attachmentCollection.Fields.GetByName("file")
		if fileField != nil {
			if ff, ok := fileField.(*core.FileField); ok {
				// Empty MimeTypes array means allow all file types
				if len(ff.MimeTypes) > 0 {
					ff.MimeTypes = []string{}
					needsUpdate = true
				}
				// Ensure max size is set correctly
				if ff.MaxSize != 52428800 {
					ff.MaxSize = 52428800
					needsUpdate = true
				}
			}
		}

		// Ensure rules are public
		if attachmentCollection.CreateRule == nil || *attachmentCollection.CreateRule != "" {
			attachmentCollection.CreateRule = types.Pointer("")
			needsUpdate = true
		}
		if attachmentCollection.ListRule == nil || *attachmentCollection.ListRule != "" {
			attachmentCollection.ListRule = types.Pointer("")
			needsUpdate = true
		}
		if attachmentCollection.ViewRule == nil || *attachmentCollection.ViewRule != "" {
			attachmentCollection.ViewRule = types.Pointer("")
			needsUpdate = true
		}

		if needsUpdate {
			if err := app.Save(attachmentCollection); err != nil {
				return err
			}
			log.Println("Updated collection: chat_attachments (allowing all file types and public rules)")
		}
	}

	// 5. channel_messages (for persistent message storage with enhanced permissions)
	channelMessageCollection, err := app.FindCollectionByNameOrId("channel_messages")
	if err != nil {
		channelMessageCollection = core.NewBaseCollection("channel_messages")
		channelMessageCollection.Fields.Add(
			&core.TextField{Name: "message_id", Required: true},
			&core.TextField{Name: "channel", Required: true},
			&core.TextField{Name: "sender_id"},           // User ID for registered users (optional for guests)
			&core.TextField{Name: "sender_nickname"},     // Sender nickname
			&core.TextField{Name: "content", Required: true},
			&core.SelectField{
				Name:      "message_type",
				Values:    []string{"text", "image", "file", "system"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.TextField{Name: "reply_to"},            // Reply to message ID (optional)
			&core.DateField{Name: "timestamp", Required: true},
			&core.NumberField{Name: "nats_sequence"},    // NATS stream sequence number
			&core.TextField{Name: "sender_pubkey"},      // Message signer's public key
			&core.TextField{Name: "signature"},          // Message signature
			&core.BoolField{Name: "archived"},           // Flag for archived messages
			&core.TextField{Name: "archive_location"},   // S3/WebDAV path if archived
			&core.BoolField{Name: "edited"},             // Flag for edited messages
			&core.DateField{Name: "edited_at"},          // Last edit timestamp
			&core.JSONField{Name: "attachments", MaxSize: 4096}, // JSON array of attachment metadata
			&core.RelationField{
				Name:          "channel_record",
				CollectionId:  channelCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      false, // Allow messages for channels not in DB
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance
		channelMessageCollection.Indexes = []string{
			"CREATE INDEX idx_channel_messages_channel ON channel_messages (channel)",
			"CREATE INDEX idx_channel_messages_timestamp ON channel_messages (timestamp)",
			"CREATE INDEX idx_channel_messages_sender ON channel_messages (sender_id)",
			"CREATE INDEX idx_channel_messages_type ON channel_messages (message_type)",
			"CREATE INDEX idx_channel_messages_archived ON channel_messages (archived)",
			"CREATE UNIQUE INDEX idx_channel_messages_message_id ON channel_messages (message_id)",
			"CREATE INDEX idx_channel_messages_channel_timestamp_seq ON channel_messages (channel, timestamp DESC, nats_sequence DESC)",
		}

		if err := app.Save(channelMessageCollection); err != nil {
			return err
		}
		log.Println("Created collection: channel_messages")
	} else {
		// Update existing collection to add new fields if missing
		needsUpdate := false
		if channelMessageCollection.Fields.GetByName("sender_id") == nil {
			channelMessageCollection.Fields.Add(&core.TextField{Name: "sender_id"})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("sender_nickname") == nil {
			channelMessageCollection.Fields.Add(&core.TextField{Name: "sender_nickname"})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("message_type") == nil {
			channelMessageCollection.Fields.Add(&core.SelectField{
				Name:      "message_type",
				Values:    []string{"text", "image", "file", "system"},
				MaxSelect: 1,
				Required:  true,
			})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("reply_to") == nil {
			channelMessageCollection.Fields.Add(&core.TextField{Name: "reply_to"})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("sender_pubkey") == nil {
			channelMessageCollection.Fields.Add(&core.TextField{Name: "sender_pubkey"})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("signature") == nil {
			channelMessageCollection.Fields.Add(&core.TextField{Name: "signature"})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("edited") == nil {
			channelMessageCollection.Fields.Add(&core.BoolField{Name: "edited"})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("edited_at") == nil {
			channelMessageCollection.Fields.Add(&core.DateField{Name: "edited_at"})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("attachments") == nil {
			channelMessageCollection.Fields.Add(&core.JSONField{Name: "attachments", MaxSize: 4096})
			needsUpdate = true
		}
		if channelMessageCollection.Fields.GetByName("channel_record") == nil {
			channelMessageCollection.Fields.Add(&core.RelationField{
				Name:          "channel_record",
				CollectionId:  channelCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      false,
			})
			needsUpdate = true
		}

		if needsUpdate {
			if err := app.Save(channelMessageCollection); err != nil {
				return err
			}
			log.Println("Updated collection: channel_messages (added enhanced fields)")
		}
	}

	// 5. archive_config (for S3/WebDAV configuration)
	archiveConfigCollection, err := app.FindCollectionByNameOrId("archive_config")
	if err != nil {
		archiveConfigCollection = core.NewBaseCollection("archive_config")
		archiveConfigCollection.Fields.Add(
			&core.TextField{Name: "name", Required: true},
			&core.SelectField{
				Name:      "type",
				Values:    []string{"s3", "webdav", "local"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.BoolField{Name: "enabled"},
			&core.JSONField{Name: "config", MaxSize: 4096}, // Store connection details
			&core.NumberField{Name: "archive_after_days"},  // Archive messages older than X days
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		if err := app.Save(archiveConfigCollection); err != nil {
			return err
		}
		log.Println("Created collection: archive_config")
	}

	// 6. bots (for bot management and authentication)
	botCollection, err := app.FindCollectionByNameOrId("bots")
	if err != nil {
		botCollection = core.NewBaseCollection("bots")
		botCollection.Fields.Add(
			&core.TextField{Name: "name", Required: true},
			&core.TextField{Name: "token", Required: true}, // Auth token for HTTP header
			&core.TextField{Name: "description"},
			&core.RelationField{
				Name:          "channel",
				CollectionId:  channelCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      true,
			},
			&core.BoolField{Name: "enabled"}, // Whether bot is active
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add unique index for token
		botCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_bots_token ON bots (token)",
		}

		if err := app.Save(botCollection); err != nil {
			return err
		}
		log.Println("Created collection: bots")
	}

	// Create default channels if empty
	totalChannels, err := app.CountRecords("channels")
	if err == nil && totalChannels == 0 {
		defaultChannels := []struct {
			name               string
			description        string
			persistMessages    bool
			allowGuestMessages bool
			allowGuestUploads  bool
			isPrivate          bool
		}{
			{"general", "General discussion", true, true, true, false},
			{"random", "Random chat", true, true, true, false},
			{"announcements", "Important announcements", true, false, false, false},
			{"temp", "Temporary chat (no persistence)", false, true, true, false},
			{"groups", "Group discussions (requires membership)", true, false, false, true},
		}

		for _, ch := range defaultChannels {
			record := core.NewRecord(channelCollection)
			record.Set("name", ch.name)
			record.Set("description", ch.description)
			record.Set("type", "public") // Default to public channel type
			record.Set("persist_messages", ch.persistMessages)
			record.Set("active", true)
			record.Set("message_count", 0)
			record.Set("allow_guest_messages", ch.allowGuestMessages)
			record.Set("allow_guest_uploads", ch.allowGuestUploads)
			record.Set("is_private", ch.isPrivate)

			// Set permissions based on channel type
			if ch.name == "groups" {
				record.Set("type", "group")
				record.Set("require_auth_to_send", true)
				record.Set("allowed_senders", "members")
			} else {
				record.Set("type", "public")
				record.Set("require_auth_to_send", false)
				record.Set("allowed_senders", "all")
			}

			if err := app.Save(record); err != nil {
				log.Printf("Failed to create default channel %s: %v", ch.name, err)
			} else {
				log.Printf("Created default channel: %s (persist: %v)", ch.name, ch.persistMessages)
			}
		}
	}

	// Application configuration (frontend settings)
	configCollection, err := app.FindCollectionByNameOrId("app_config")
	if err != nil {
		configCollection = core.NewBaseCollection("app_config")
		configCollection.Fields.Add(
			&core.TextField{Name: "key", Required: true},
			&core.TextField{Name: "value"},
		)
		configCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_app_config_key ON app_config (key)",
		}

		if err := app.Save(configCollection); err != nil {
			return err
		}
		log.Println("Created collection: app_config")
	}

	if _, err := app.FindFirstRecordByData("app_config", "key", "nats_ws_url"); err != nil {
		record := core.NewRecord(configCollection)
		record.Set("key", "nats_ws_url")
		record.Set("value", os.Getenv("NATS_WS_PUBLIC_URL"))
		if err := app.Save(record); err != nil {
			log.Printf("Failed to create default app_config entry: %v", err)
		} else {
			log.Println("Created default nats_ws_url app_config entry")
		}
	}

	// Create default site_name if not present
	if _, err := app.FindFirstRecordByData("app_config", "key", "site_name"); err != nil {
		siteName := "litmsg.local" // Default site name
		if envSiteName := os.Getenv("SITE_NAME"); envSiteName != "" {
			siteName = envSiteName
		}

		record := core.NewRecord(configCollection)
		record.Set("key", "site_name")
		record.Set("value", siteName)
		if err := app.Save(record); err != nil {
			log.Printf("Failed to create default site_name app_config entry: %v", err)
		} else {
			log.Printf("Created default site_name app_config entry: %s", siteName)
		}
	}

	// Create default allow_auto_register if not present
	if _, err := app.FindFirstRecordByData("app_config", "key", "allow_auto_register"); err != nil {
		allowAutoRegister := "false" // Default to disabled for security
		if envAllowAutoRegister := os.Getenv("ALLOW_AUTO_REGISTER"); envAllowAutoRegister != "" {
			allowAutoRegister = envAllowAutoRegister
		}

		record := core.NewRecord(configCollection)
		record.Set("key", "allow_auto_register")
		record.Set("value", allowAutoRegister)
		if err := app.Save(record); err != nil {
			log.Printf("Failed to create default allow_auto_register app_config entry: %v", err)
		} else {
			log.Printf("Created default allow_auto_register app_config entry: %s", allowAutoRegister)
		}
	}

	// 12. user_channel_permissions (for managing user channel access)
	userChannelPermCollection, err := app.FindCollectionByNameOrId("user_channel_permissions")
	if err != nil {
		userChannelPermCollection = core.NewBaseCollection("user_channel_permissions")
		userChannelPermCollection.Fields.Add(
			&core.TextField{Name: "pubkey", Required: true},     // User's ed25519 public key
			&core.TextField{Name: "site_host", Required: true},  // User's originating site
			&core.TextField{Name: "channel_id", Required: true}, // Channel ID user has access to
			&core.SelectField{
				Name:      "permission",
				Values:    []string{"read", "write", "admin"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add composite index for user-channel permission lookup
		userChannelPermCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_user_channel_perm_pubkey_channel ON user_channel_permissions (pubkey, channel_id)",
			"CREATE INDEX idx_user_channel_perm_site ON user_channel_permissions (site_host)",
		}

		if err := app.Save(userChannelPermCollection); err != nil {
			return err
		}
		log.Println("Created collection: user_channel_permissions")
	}

	
	// Create default instance if empty
	total, err := app.CountRecords("nats_instances")
	if err == nil && total == 0 {
		// Read configuration from init_config.env file
		instanceName := getDefaultConfig("NATS_INSTANCE_NAME", "default")
		host := getDefaultConfig("NATS_HOST", "0.0.0.0")
		port, _ := strconv.Atoi(getDefaultConfig("NATS_PORT", "4222"))
		httpPort, _ := strconv.Atoi(getDefaultConfig("NATS_HTTP_PORT", "8222"))
		wsPort, _ := strconv.Atoi(getDefaultConfig("NATS_WS_PORT", "8223"))
		enableJetstream, _ := strconv.ParseBool(getDefaultConfig("NATS_ENABLE_JETSTREAM", "true"))
		storeDir := getDefaultConfig("NATS_STORE_DIR", "pb_data/nats_stream")
		enabled, _ := strconv.ParseBool(getDefaultConfig("NATS_ENABLED", "true"))

		// NKeys configuration
		enableNKeysAuth, _ := strconv.ParseBool(getDefaultConfig("NATS_ENABLE_NKEYS_AUTH", "false"))
		operatorKeyFile := getDefaultConfig("NATS_OPERATOR_KEY_FILE", "")
		systemAccountKeyFile := getDefaultConfig("NATS_SYSTEM_ACCOUNT_KEY_FILE", "")
		systemUserKeyFile := getDefaultConfig("NATS_SYSTEM_USER_KEY_FILE", "")
		accountsJwtDir := getDefaultConfig("NATS_ACCOUNTS_JWT_DIR", "pb_data/nats/accounts")
		nkeysDir := getDefaultConfig("NATS_NKEYS_DIR", "pb_data/nats/keys")
		allowOperatorAccountUpdate, _ := strconv.ParseBool(getDefaultConfig("NATS_ALLOW_OPERATOR_ACCOUNT_UPDATE", "false"))
		autoResolveNKeys, _ := strconv.ParseBool(getDefaultConfig("NATS_AUTO_RESOLVE_NKEYS", "true"))
		generateDefaultKeys, _ := strconv.ParseBool(getDefaultConfig("NATS_GENERATE_DEFAULT_KEYS", "true"))
		nkeysAuthTimeout, _ := strconv.Atoi(getDefaultConfig("NATS_NKEYS_AUTH_TIMEOUT", "5"))
		allowAnonymous, _ := strconv.ParseBool(getDefaultConfig("NATS_ALLOW_ANONYMOUS", "false"))
		authJwtFile := getDefaultConfig("NATS_AUTH_JWT_FILE", "")
		enableAuthz, _ := strconv.ParseBool(getDefaultConfig("NATS_ENABLE_AUTHZ", "false"))
		defaultUserPermissions := getDefaultConfig("NATS_DEFAULT_USER_PERMISSIONS", "publish,subscribe")
		enableNKeysLogging, _ := strconv.ParseBool(getDefaultConfig("NATS_ENABLE_NKEYS_LOGGING", "true"))
		logAuthFailures, _ := strconv.ParseBool(getDefaultConfig("NATS_LOG_AUTH_FAILURES", "true"))
		logAuthSuccess, _ := strconv.ParseBool(getDefaultConfig("NATS_LOG_AUTH_SUCCESS", "true"))

		record := core.NewRecord(instanceCollection)
		record.Set("name", instanceName)
		record.Set("host", host)
		record.Set("port", port)
		record.Set("http_port", httpPort)
		record.Set("ws_port", wsPort)
		record.Set("enable_jetstream", enableJetstream)
		record.Set("store_dir", storeDir)
		record.Set("enabled", enabled)

		// Set NKeys configuration
		record.Set("enable_nkeys_auth", enableNKeysAuth)
		record.Set("operator_key_file", operatorKeyFile)
		record.Set("system_account_key_file", systemAccountKeyFile)
		record.Set("system_user_key_file", systemUserKeyFile)
		record.Set("accounts_jwt_dir", accountsJwtDir)
		record.Set("nkeys_dir", nkeysDir)
		record.Set("allow_operator_account_update", allowOperatorAccountUpdate)
		record.Set("auto_resolve_nkeys", autoResolveNKeys)
		record.Set("generate_default_keys", generateDefaultKeys)
		record.Set("nkeys_auth_timeout", nkeysAuthTimeout)
		record.Set("allow_anonymous", allowAnonymous)
		record.Set("auth_jwt_file", authJwtFile)
		record.Set("enable_authz", enableAuthz)
		record.Set("default_user_permissions", defaultUserPermissions)
		record.Set("enable_nkeys_logging", enableNKeysLogging)
		record.Set("log_auth_failures", logAuthFailures)
		record.Set("log_auth_success", logAuthSuccess)

		if err := app.Save(record); err != nil {
			log.Printf("Failed to create default nats instance: %v", err)
		} else {
			log.Printf("Created default nats instance record from config: name=%s, host=%s, port=%d", instanceName, host, port)
		}
	}

	// 14. private_conversations (for DM and group chats)
	privateConvCollection, err := app.FindCollectionByNameOrId("private_conversations")
	if err != nil {
		privateConvCollection = core.NewBaseCollection("private_conversations")
		privateConvCollection.Fields.Add(
			// For private_message (1-to-1), most metadata is derived from members
			&core.TextField{Name: "name", Required: false}, // Name/alias for the conversation (for group chats)
			&core.TextField{Name: "avatar", Required: false}, // Avatar URL or identifier
			&core.TextField{Name: "description", Required: false}, // Description for group chats
			&core.SelectField{
				Name:      "type",
				Values:    []string{"private_message", "group"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.NumberField{Name: "max_members", Required: true}, // Maximum members allowed
			&core.TextField{Name: "last_activity", Required: false}, // ISO timestamp of last activity
			&core.RelationField{
				Name:          "created_by",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      true,
			},
			&core.BoolField{Name: "active", Required: true},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance (optimized for 1-to-1 private messages)
		privateConvCollection.Indexes = []string{
			"CREATE INDEX idx_private_conversations_created_by ON private_conversations (created_by)",
			"CREATE INDEX idx_private_conversations_active ON private_conversations (active)",
			"CREATE INDEX idx_private_conversations_updated ON private_conversations (updated DESC)",
			"CREATE INDEX idx_private_conversations_last_activity ON private_conversations (last_activity DESC)",
		}

		if err := app.Save(privateConvCollection); err != nil {
			return err
		}
		log.Println("Created collection: private_conversations")
	} else {
		// Update existing collection to add missing fields for conversation creation
		log.Println("Force updating private_conversations collection with correct schema...")

		// Clear all existing fields and add the correct ones
		privateConvCollection.Fields = core.NewFieldsList()

		// Add all required fields with correct configuration
		privateConvCollection.Fields.Add(&core.TextField{Name: "name", Required: false})
		privateConvCollection.Fields.Add(&core.TextField{Name: "avatar", Required: false})
		privateConvCollection.Fields.Add(&core.TextField{Name: "description", Required: false})
		privateConvCollection.Fields.Add(&core.SelectField{
			Name:      "type",
			Values:    []string{"private_message", "group"},
			MaxSelect: 1,
			Required:  true,
		})
		privateConvCollection.Fields.Add(&core.NumberField{Name: "max_members", Required: true})
		privateConvCollection.Fields.Add(&core.RelationField{
			Name:          "created_by",
			CollectionId:  chatUserCollection.Id,
			CascadeDelete: false,
			MaxSelect:     1,
			Required:      true,
		})
		privateConvCollection.Fields.Add(&core.BoolField{Name: "active", Required: true})
		privateConvCollection.Fields.Add(&core.TextField{Name: "last_activity", Required: false})
		privateConvCollection.Fields.Add(&core.AutodateField{Name: "created", OnCreate: true})
		privateConvCollection.Fields.Add(&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true})

		log.Println("Saving completely updated private_conversations collection schema...")
		if err := app.Save(privateConvCollection); err != nil {
			log.Printf("Failed to update private_conversations collection: %v", err)
			return err
		}
		log.Println("Updated collection: private_conversations (complete schema reset)")
	}

	// 15. private_conversation_members (for conversation membership)
	privateConvMemberCollection, err := app.FindCollectionByNameOrId("private_conversation_members")
	if err != nil {
		privateConvMemberCollection = core.NewBaseCollection("private_conversation_members")
		privateConvMemberCollection.Fields.Add(
			&core.RelationField{
				Name:          "conversation",
				CollectionId:  privateConvCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      true,
			},
			&core.RelationField{
				Name:          "user",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      true,
			},
			// For 1-to-1 private messages, both users are equal (no complex roles needed)
			&core.SelectField{
				Name:      "role",
				Values:    []string{"creator", "participant"},
				MaxSelect: 1,
				Required:  true,
				},
			&core.BoolField{Name: "muted", Required: true},

			&core.AutodateField{Name: "joined_at", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance (optimized for 1-to-1 private messages)
		privateConvMemberCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_private_conv_members_conv_user ON private_conversation_members (conversation, user)",
			"CREATE INDEX idx_private_conv_members_user ON private_conversation_members (user)",
			"CREATE INDEX idx_private_conv_members_joined_at ON private_conversation_members (joined_at DESC)",
		}

		if err := app.Save(privateConvMemberCollection); err != nil {
			return err
		}
		log.Println("Created collection: private_conversation_members")
	} else {
		// Force update existing collection with correct schema
		log.Println("Force updating private_conversation_members collection with correct schema...")

		// Clear all existing fields and add the correct ones
		privateConvMemberCollection.Fields = core.NewFieldsList()

		// Add all required fields with correct configuration
		privateConvMemberCollection.Fields.Add(&core.RelationField{
			Name:          "conversation",
			CollectionId:  privateConvCollection.Id,
			CascadeDelete: true,
			MaxSelect:     1,
			Required:      true,
		})
		privateConvMemberCollection.Fields.Add(&core.RelationField{
			Name:          "user",
			CollectionId:  chatUserCollection.Id,
			CascadeDelete: true,
			MaxSelect:     1,
			Required:      true,
		})
		privateConvMemberCollection.Fields.Add(&core.SelectField{
			Name:      "role",
			Values:    []string{"creator", "participant"},
			MaxSelect: 1,
			Required:  true,
		})
		privateConvMemberCollection.Fields.Add(&core.BoolField{Name: "muted", Required: false})
		privateConvMemberCollection.Fields.Add(&core.AutodateField{Name: "joined_at", OnCreate: true})
		privateConvMemberCollection.Fields.Add(&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true})

		log.Println("Saving updated private_conversation_members collection schema...")
		if err := app.Save(privateConvMemberCollection); err != nil {
			log.Printf("Failed to update private_conversation_members collection: %v", err)
			return err
		}
		log.Println("Updated collection: private_conversation_members (forced update with correct values)")
	}

    // 16. private_messages (for DM and group chat messages)
    privateMsgCollection, err := app.FindCollectionByNameOrId("private_messages")
    if err != nil {
        privateMsgCollection = core.NewBaseCollection("private_messages")
        privateMsgCollection.Fields.Add(
            &core.TextField{Name: "conversation_id", Required: true},
            &core.TextField{Name: "message_id", Required: true}, // Unique message ID
            &core.RelationField{
                Name:          "sender",
                CollectionId:  chatUserCollection.Id,
                CascadeDelete: true,
                MaxSelect:     1,
                Required:      true,
            },
            &core.TextField{Name: "content", Required: true},
            &core.SelectField{
                Name:      "message_type",
                Values:    []string{"text", "image", "file", "system"},
                MaxSelect: 1,
                Required:  true,
            },
            &core.JSONField{Name: "attachments", MaxSize: 2048}, // Array of attachment metadata
            &core.DateField{Name: "timestamp", Required: true},
            &core.TextField{Name: "reply_to", Required: false}, // Reply to message ID
            &core.BoolField{Name: "edited", Required: false},   // Whether message is edited
            &core.DateField{Name: "edited_at", Required: false},
            &core.TextField{Name: "pubkey", Required: false},    // Message signer's public key
            &core.TextField{Name: "signature", Required: false}, // Message signature
            &core.BoolField{Name: "deleted", Required: false},   // Soft delete flag
            &core.AutodateField{Name: "created", OnCreate: true},
            &core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
        )

        // Add indexes for better query performance
        privateMsgCollection.Indexes = []string{
            "CREATE UNIQUE INDEX idx_private_messages_message_id ON private_messages (message_id)",
            "CREATE INDEX idx_private_messages_conversation ON private_messages (conversation_id)",
            "CREATE INDEX idx_private_messages_sender ON private_messages (sender)",
            "CREATE INDEX idx_private_messages_timestamp ON private_messages (timestamp)",
            "CREATE INDEX idx_private_messages_deleted ON private_messages (deleted)",
        }

        if err := app.Save(privateMsgCollection); err != nil {
            return err
        }
        log.Println("Created collection: private_messages")
    } else {
        // Force update existing collection to avoid strict required flags on bool fields
        log.Println("Force updating private_messages collection with correct schema...")
        privateMsgCollection.Fields = core.NewFieldsList()
        privateMsgCollection.Fields.Add(
            &core.TextField{Name: "conversation_id", Required: true},
            &core.TextField{Name: "message_id", Required: true}, // Unique message ID
            &core.RelationField{
                Name:          "sender",
                CollectionId:  chatUserCollection.Id,
                CascadeDelete: true,
                MaxSelect:     1,
                Required:      true,
            },
            &core.TextField{Name: "content", Required: true},
            &core.SelectField{
                Name:      "message_type",
                Values:    []string{"text", "image", "file", "system"},
                MaxSelect: 1,
                Required:  true,
            },
            &core.JSONField{Name: "attachments", MaxSize: 2048},
            &core.DateField{Name: "timestamp", Required: true},
            &core.TextField{Name: "reply_to", Required: false},
            &core.BoolField{Name: "edited", Required: false},
            &core.DateField{Name: "edited_at", Required: false},
            &core.TextField{Name: "pubkey", Required: false},
            &core.TextField{Name: "signature", Required: false},
            &core.BoolField{Name: "deleted", Required: false},
            &core.AutodateField{Name: "created", OnCreate: true},
            &core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
        )
        // Preserve or set indexes
        privateMsgCollection.Indexes = []string{
            "CREATE UNIQUE INDEX idx_private_messages_message_id ON private_messages (message_id)",
            "CREATE INDEX idx_private_messages_conversation ON private_messages (conversation_id)",
            "CREATE INDEX idx_private_messages_sender ON private_messages (sender)",
            "CREATE INDEX idx_private_messages_timestamp ON private_messages (timestamp)",
            "CREATE INDEX idx_private_messages_deleted ON private_messages (deleted)",
        }
        log.Println("Saving updated private_messages collection schema...")
        if err := app.Save(privateMsgCollection); err != nil {
            log.Printf("Failed to update private_messages collection: %v", err)
            return err
        }
        log.Println("Updated collection: private_messages (forced update with relaxed bool requirements)")
    }

	// 17. conversation_invitations (for conversation invites)
	conversationInviteCollection, err := app.FindCollectionByNameOrId("conversation_invitations")
	if err != nil {
		conversationInviteCollection = core.NewBaseCollection("conversation_invitations")
		conversationInviteCollection.Fields.Add(
			&core.RelationField{
				Name:          "conversation",
				CollectionId:  privateConvCollection.Id,
				CascadeDelete: true,
				MaxSelect:     1,
				Required:      true,
			},
			&core.TextField{Name: "invite_code", Required: true}, // Unique invite code
			&core.RelationField{
				Name:          "invited_by",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      true,
			},
			&core.RelationField{
				Name:          "target_user",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      false, // Can be null for public invites
			},
			&core.NumberField{Name: "uses", Required: true},      // Number of times used
			&core.NumberField{Name: "max_uses", Required: true},  // Max allowed uses (0 = unlimited)
			&core.DateField{Name: "expires_at", Required: false}, // Expiration date (optional)
			&core.SelectField{
				Name:      "status",
				Values:    []string{"pending", "accepted", "expired", "revoked"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance
		conversationInviteCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_conv_invitations_code ON conversation_invitations (invite_code)",
			"CREATE INDEX idx_conv_invitations_conversation ON conversation_invitations (conversation)",
			"CREATE INDEX idx_conv_invitations_target_user ON conversation_invitations (target_user)",
			"CREATE INDEX idx_conv_invitations_status ON conversation_invitations (status)",
			"CREATE INDEX idx_conv_invitations_expires ON conversation_invitations (expires_at)",
		}

		if err := app.Save(conversationInviteCollection); err != nil {
			return err
		}
		log.Println("Created collection: conversation_invitations")
	}

	// 18. saved_messages (redesigned as rich text notes - like Notion/Evernote)
	savedMessagesCollection, err := app.FindCollectionByNameOrId("saved_messages")
	if err != nil {
		savedMessagesCollection = core.NewBaseCollection("saved_messages")
		savedMessagesCollection.Fields.Add(
			&core.TextField{Name: "user_id", Required: true}, // User ID of who owns this saved message
			&core.TextField{Name: "title", Required: true}, // Note title (can be auto-generated from content)
			&core.TextField{Name: "content", Required: true}, // Rich text content (HTML/Markdown)
			&core.TextField{Name: "content_type", Required: true}, // "text", "markdown", "html"
			&core.TextField{Name: "category"}, // User-defined category (work, personal, important, etc.)
			&core.TextField{Name: "tags"}, // Comma-separated tags for better organization
			&core.TextField{Name: "folder"}, // Optional folder organization
			&core.JSONField{Name: "source_info", MaxSize: 2048}, // JSON object with original message info (optional)
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance with proper user isolation
		savedMessagesCollection.Indexes = []string{
			"CREATE INDEX idx_saved_messages_user_id ON saved_messages (user_id)",
			"CREATE INDEX idx_saved_messages_updated ON saved_messages (user_id, updated DESC)",
			"CREATE INDEX idx_saved_messages_category ON saved_messages (user_id, category)",
			"CREATE INDEX idx_saved_messages_folder ON saved_messages (user_id, folder)",
			"CREATE INDEX idx_saved_messages_content ON saved_messages (user_id, content)", // Only index content for full-text search
		}

		// Set access rules - users can only access their own saved messages
		savedMessagesCollection.ListRule = types.Pointer("user_id = '{user}'") // Users only see their own saved messages
		savedMessagesCollection.ViewRule = types.Pointer("user_id = '{user}'")
		savedMessagesCollection.CreateRule = types.Pointer("user_id = '{user}'")
		savedMessagesCollection.UpdateRule = types.Pointer("user_id = '{user}'")
		savedMessagesCollection.DeleteRule = types.Pointer("user_id = '{user}'")

		if err := app.Save(savedMessagesCollection); err != nil {
			return err
		}
		log.Println("Created collection: saved_messages (rich text notes design)")
	} else {
		// Update existing collection to rich text schema
		needsUpdate := false
		hasOldFields := false
		oldFields := []string{"original_message_id", "original_channel_id", "message_source", "message_id", "channel_name", "sender", "sender_nickname", "original_timestamp", "sender_pubkey", "attachments"}

		// Check if we need to migrate from old schema
		for _, fieldName := range oldFields {
			if savedMessagesCollection.Fields.GetByName(fieldName) != nil {
				hasOldFields = true
				break
			}
		}

		if hasOldFields {
			log.Println("Migrating saved_messages to rich text notes design - dropping and recreating collection")

			// Delete the old collection since we can't change field types
			if err := app.Delete(savedMessagesCollection); err != nil {
				log.Printf("Failed to delete old saved_messages collection: %v", err)
				return err
			}

			// Create new collection with correct schema
			savedMessagesCollection = core.NewBaseCollection("saved_messages")
			savedMessagesCollection.Fields.Add(
				&core.TextField{Name: "user_id", Required: true}, // User ID of who owns this saved message
				&core.TextField{Name: "title", Required: true}, // Note title (can be auto-generated from content)
				&core.TextField{Name: "content", Required: true}, // Rich text content (HTML/Markdown)
				&core.TextField{Name: "content_type", Required: true}, // "text", "markdown", "html"
				&core.TextField{Name: "category"}, // User-defined category (work, personal, important, etc.)
				&core.TextField{Name: "tags"}, // Comma-separated tags for better organization
				&core.TextField{Name: "folder"}, // Optional folder organization
				&core.JSONField{Name: "source_info", MaxSize: 2048}, // JSON object with original message info (optional)
				&core.AutodateField{Name: "created", OnCreate: true},
				&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
			)

			// Add indexes for better query performance with proper user isolation
			savedMessagesCollection.Indexes = []string{
				"CREATE INDEX idx_saved_messages_user_id ON saved_messages (user_id)",
				"CREATE INDEX idx_saved_messages_updated ON saved_messages (user_id, updated DESC)",
				"CREATE INDEX idx_saved_messages_category ON saved_messages (user_id, category)",
				"CREATE INDEX idx_saved_messages_folder ON saved_messages (user_id, folder)",
				"CREATE INDEX idx_saved_messages_content ON saved_messages (user_id, content)", // Only index content for full-text search
			}

			// Set access rules - users can only access their own saved messages
			savedMessagesCollection.ListRule = types.Pointer("user_id = '{user}'") // Users only see their own saved messages
			savedMessagesCollection.ViewRule = types.Pointer("user_id = '{user}'")
			savedMessagesCollection.CreateRule = types.Pointer("user_id = '{user}'")
			savedMessagesCollection.UpdateRule = types.Pointer("user_id = '{user}'")
			savedMessagesCollection.DeleteRule = types.Pointer("user_id = '{user}'")

			needsUpdate = true
		} else {
			// Add missing fields for rich text design
			if savedMessagesCollection.Fields.GetByName("title") == nil {
				savedMessagesCollection.Fields.Add(&core.TextField{Name: "title", Required: true})
				needsUpdate = true
			}
			if savedMessagesCollection.Fields.GetByName("content") == nil {
				savedMessagesCollection.Fields.Add(&core.TextField{Name: "content", Required: true})
				needsUpdate = true
			}
			if savedMessagesCollection.Fields.GetByName("content_type") == nil {
				savedMessagesCollection.Fields.Add(&core.TextField{Name: "content_type", Required: true})
				needsUpdate = true
			}
			if savedMessagesCollection.Fields.GetByName("source_info") == nil {
				savedMessagesCollection.Fields.Add(&core.JSONField{Name: "source_info", MaxSize: 2048})
				needsUpdate = true
			}
		}

		// Update indexes only if we didn't delete and recreate
		if !hasOldFields {
			newIndexes := []string{
				"CREATE INDEX idx_saved_messages_user_id ON saved_messages (user_id)",
				"CREATE INDEX idx_saved_messages_updated ON saved_messages (user_id, updated DESC)",
				"CREATE INDEX idx_saved_messages_category ON saved_messages (user_id, category)",
				"CREATE INDEX idx_saved_messages_folder ON saved_messages (user_id, folder)",
				"CREATE INDEX idx_saved_messages_content ON saved_messages (user_id, content)", // Only index content for full-text search
			}

			if strings.Join(savedMessagesCollection.Indexes, "\n") != strings.Join(newIndexes, "\n") {
				savedMessagesCollection.Indexes = newIndexes
				needsUpdate = true
			}
		}

		// Set proper access rules for user isolation (only if we didn't delete and recreate)
		if !hasOldFields {
			if savedMessagesCollection.ListRule == nil || *savedMessagesCollection.ListRule != "user_id = '{user}'" {
				savedMessagesCollection.ListRule = types.Pointer("user_id = '{user}'")
				savedMessagesCollection.ViewRule = types.Pointer("user_id = '{user}'")
				savedMessagesCollection.CreateRule = types.Pointer("user_id = '{user}'")
				savedMessagesCollection.UpdateRule = types.Pointer("user_id = '{user}'")
				savedMessagesCollection.DeleteRule = types.Pointer("user_id = '{user}'")
				needsUpdate = true
			}
		}

		if needsUpdate {
			if err := app.Save(savedMessagesCollection); err != nil {
				return err
			}
			log.Println("Updated collection: saved_messages (rich text notes design)")
		}
	}

	// 19. user_sessions (for session-level NATS channels and temporary messaging)
	userSessionCollection, err := app.FindCollectionByNameOrId("user_sessions")
	if err != nil {
		userSessionCollection = core.NewBaseCollection("user_sessions")
		userSessionCollection.Fields.Add(
			&core.TextField{Name: "user_id", Required: true}, // Link to chat_users
			&core.TextField{Name: "pubkey", Required: true}, // User's public key
			&core.TextField{Name: "nats_channel", Required: true}, // NATS channel for this session
			&core.BoolField{Name: "is_active", Required: true}, // Whether session is active
			&core.DateField{Name: "expires_at", Required: true}, // Session expiration time
			&core.TextField{Name: "user_agent"}, // Browser user agent
			&core.TextField{Name: "ip_address"}, // Client IP address
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "last_active", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for efficient session management
		userSessionCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_user_sessions_nats_channel ON user_sessions (nats_channel)",
			"CREATE INDEX idx_user_sessions_user_id ON user_sessions (user_id)",
			"CREATE INDEX idx_user_sessions_pubkey ON user_sessions (pubkey)",
			"CREATE INDEX idx_user_sessions_active ON user_sessions (is_active)",
			"CREATE INDEX idx_user_sessions_expires ON user_sessions (expires_at)",
			"CREATE INDEX idx_user_sessions_last_active ON user_sessions (last_active)",
		}

		// Set access rules - users can only access their own sessions
		userSessionCollection.ListRule = types.Pointer("user_id = '{user}'")
		userSessionCollection.ViewRule = types.Pointer("user_id = '{user}'")
		userSessionCollection.CreateRule = types.Pointer("user_id = '{user}'")
		userSessionCollection.UpdateRule = types.Pointer("user_id = '{user}'")
		userSessionCollection.DeleteRule = types.Pointer("user_id = '{user}'")

		if err := app.Save(userSessionCollection); err != nil {
			return err
		}
		log.Println("Created collection: user_sessions")
	} else {
		// Update existing collection if needed
		needsUpdate := false
		if userSessionCollection.Fields.GetByName("nats_channel") == nil {
			userSessionCollection.Fields.Add(&core.TextField{Name: "nats_channel", Required: true})
			needsUpdate = true
		}
		if userSessionCollection.Fields.GetByName("expires_at") == nil {
			userSessionCollection.Fields.Add(&core.DateField{Name: "expires_at", Required: true})
			needsUpdate = true
		}
		if userSessionCollection.Fields.GetByName("user_agent") == nil {
			userSessionCollection.Fields.Add(&core.TextField{Name: "user_agent"})
			needsUpdate = true
		}
		if userSessionCollection.Fields.GetByName("ip_address") == nil {
			userSessionCollection.Fields.Add(&core.TextField{Name: "ip_address"})
			needsUpdate = true
		}

		// Update indexes if needed
		newIndexes := []string{
			"CREATE UNIQUE INDEX idx_user_sessions_nats_channel ON user_sessions (nats_channel)",
			"CREATE INDEX idx_user_sessions_user_id ON user_sessions (user_id)",
			"CREATE INDEX idx_user_sessions_pubkey ON user_sessions (pubkey)",
			"CREATE INDEX idx_user_sessions_active ON user_sessions (is_active)",
			"CREATE INDEX idx_user_sessions_expires ON user_sessions (expires_at)",
			"CREATE INDEX idx_user_sessions_last_active ON user_sessions (last_active)",
		}
		if strings.Join(userSessionCollection.Indexes, "\n") != strings.Join(newIndexes, "\n") {
			userSessionCollection.Indexes = newIndexes
			needsUpdate = true
		}

		// Set proper access rules
		if userSessionCollection.ListRule == nil || *userSessionCollection.ListRule != "user_id = '{user}'" {
			userSessionCollection.ListRule = types.Pointer("user_id = '{user}'")
			userSessionCollection.ViewRule = types.Pointer("user_id = '{user}'")
			userSessionCollection.CreateRule = types.Pointer("user_id = '{user}'")
			userSessionCollection.UpdateRule = types.Pointer("user_id = '{user}'")
			userSessionCollection.DeleteRule = types.Pointer("user_id = '{user}'")
			needsUpdate = true
		}

		if needsUpdate {
			if err := app.Save(userSessionCollection); err != nil {
				return err
			}
			log.Println("Updated collection: user_sessions")
		}
	}

	// 20. system_notifications (for system-wide notifications and alerts)
	systemNotificationCollection, err := app.FindCollectionByNameOrId("system_notifications")
	if err != nil {
		systemNotificationCollection = core.NewBaseCollection("system_notifications")
		systemNotificationCollection.Fields.Add(
			&core.TextField{Name: "user_id", Required: true}, // Target user
			&core.TextField{Name: "session_id"}, // Optional target session
			&core.TextField{Name: "content", Required: true}, // Notification content
			&core.SelectField{
				Name:      "type",
				Values:    []string{"info", "warning", "error", "success"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.SelectField{
				Name:      "priority",
				Values:    []string{"low", "medium", "high"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.BoolField{Name: "read", Required: true}, // Read status
			&core.TextField{Name: "action_url"}, // Optional action URL for the notification
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "read_at", OnUpdate: true}, // When notification was marked as read
		)

		// Add indexes for efficient notification queries
		systemNotificationCollection.Indexes = []string{
			"CREATE INDEX idx_system_notifications_user_id ON system_notifications (user_id)",
			"CREATE INDEX idx_system_notifications_session_id ON system_notifications (session_id)",
			"CREATE INDEX idx_system_notifications_read ON system_notifications (read)",
			"CREATE INDEX idx_system_notifications_type ON system_notifications (type)",
			"CREATE INDEX idx_system_notifications_priority ON system_notifications (priority)",
			"CREATE INDEX idx_system_notifications_created ON system_notifications (created DESC)",
			"CREATE INDEX idx_system_notifications_user_read_created ON system_notifications (user_id, read, created DESC)",
		}

		// Set access rules - users can only access their own notifications
		systemNotificationCollection.ListRule = types.Pointer("user_id = '{user}'")
		systemNotificationCollection.ViewRule = types.Pointer("user_id = '{user}'")
		systemNotificationCollection.CreateRule = types.Pointer("user_id = '{user}'") // For creating system notifications (admin only)
		systemNotificationCollection.UpdateRule = types.Pointer("user_id = '{user}'")
		systemNotificationCollection.DeleteRule = types.Pointer("user_id = '{user}'")

		if err := app.Save(systemNotificationCollection); err != nil {
			return err
		}
		log.Println("Created collection: system_notifications")
	} else {
		// Update existing collection if needed
		needsUpdate := false
		if systemNotificationCollection.Fields.GetByName("session_id") == nil {
			systemNotificationCollection.Fields.Add(&core.TextField{Name: "session_id"})
			needsUpdate = true
		}
		if systemNotificationCollection.Fields.GetByName("action_url") == nil {
			systemNotificationCollection.Fields.Add(&core.TextField{Name: "action_url"})
			needsUpdate = true
		}
		if systemNotificationCollection.Fields.GetByName("read_at") == nil {
			systemNotificationCollection.Fields.Add(&core.AutodateField{Name: "read_at", OnUpdate: true})
			needsUpdate = true
		}

		// Update indexes if needed
		newIndexes := []string{
			"CREATE INDEX idx_system_notifications_user_id ON system_notifications (user_id)",
			"CREATE INDEX idx_system_notifications_session_id ON system_notifications (session_id)",
			"CREATE INDEX idx_system_notifications_read ON system_notifications (read)",
			"CREATE INDEX idx_system_notifications_type ON system_notifications (type)",
			"CREATE INDEX idx_system_notifications_priority ON system_notifications (priority)",
			"CREATE INDEX idx_system_notifications_created ON system_notifications (created DESC)",
			"CREATE INDEX idx_system_notifications_user_read_created ON system_notifications (user_id, read, created DESC)",
		}
		if strings.Join(systemNotificationCollection.Indexes, "\n") != strings.Join(newIndexes, "\n") {
			systemNotificationCollection.Indexes = newIndexes
			needsUpdate = true
		}

		// Set proper access rules
		if systemNotificationCollection.ListRule == nil || *systemNotificationCollection.ListRule != "user_id = '{user}'" {
			systemNotificationCollection.ListRule = types.Pointer("user_id = '{user}'")
			systemNotificationCollection.ViewRule = types.Pointer("user_id = '{user}'")
			systemNotificationCollection.UpdateRule = types.Pointer("user_id = '{user}'")
			systemNotificationCollection.DeleteRule = types.Pointer("user_id = '{user}'")
			needsUpdate = true
		}

		if needsUpdate {
			if err := app.Save(systemNotificationCollection); err != nil {
				return err
			}
			log.Println("Updated collection: system_notifications")
		}
	}

	// Create default admin user if not present (for PocketBase admin access)
	adminEmail := getDefaultConfig("ADMIN_EMAIL", "admin@admin.admin")
	adminPassword := getDefaultConfig("ADMIN_PASSWORD", "adminadmin")

	superuserRecords, err := app.FindRecordsByFilter("_superusers", "email = {:email}", "", 1, 0, map[string]interface{}{"email": adminEmail})
	if err != nil {
		log.Printf("Error checking for existing admin user: %v", err)
	} else if len(superuserRecords) == 0 {
		superuserCollection, err := app.FindCollectionByNameOrId("_superusers")
		if err != nil {
			return err
		}
		record := core.NewRecord(superuserCollection)
		record.Set("email", adminEmail)
		record.Set("verified", true)
		record.Set("password", adminPassword)
		record.Set("password_confirm", adminPassword)

		if err := app.Save(record); err != nil {
			log.Printf("Failed to create default admin user: %v", err)
		} else {
			log.Printf("Created default admin user: %s / %s", adminEmail, adminPassword)
		}
	}

	return nil
}
