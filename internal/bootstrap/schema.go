package bootstrap

import (
	"log"
	"os"
	"strings"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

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
			&core.BoolField{Name: "enable_jetstream"},
			&core.TextField{Name: "store_dir"},
			&core.BoolField{Name: "enabled"},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		if err := app.Save(instanceCollection); err != nil {
			return err
		}
		log.Println("Created collection: nats_instances")
	} else {
		// Update existing collection if "enabled" field is missing
		if instanceCollection.Fields.GetByName("enabled") == nil {
			instanceCollection.Fields.Add(&core.BoolField{Name: "enabled"})
			if err := app.Save(instanceCollection); err != nil {
				return err
			}
			log.Println("Updated collection: nats_instances (added 'enabled' field)")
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
		chatUserCollection, _ := app.FindCollectionByNameOrId("chat_users")

		channelCollection = core.NewBaseCollection("channels")
		channelCollection.Fields.Add(
			&core.TextField{Name: "name", Required: true},
			&core.TextField{Name: "description"},
			&core.SelectField{
				Name:      "type",
				Values:    []string{"public", "dm", "owner"},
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
				Values:    []string{"public", "dm", "owner"},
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

		// Update existing channels to ensure they have valid type values
		if needsUpdate || !strings.Contains(channelCollection.Fields.GetByName("type").(*core.SelectField).Values[0], "owner") {
			// Update the field values to include "owner"
			typeField := channelCollection.Fields.GetByName("type").(*core.SelectField)
			if !strings.Contains(strings.Join(typeField.Values, ","), "owner") {
				typeField.Values = []string{"public", "dm", "owner"}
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
		// Update existing collection to add avatar and site_host fields if missing
		needsUpdate := false
		if chatUserCollection.Fields.GetByName("site_host") == nil {
			chatUserCollection.Fields.Add(&core.TextField{Name: "site_host"})
			needsUpdate = true
		}
		if chatUserCollection.Fields.GetByName("avatar") == nil {
			chatUserCollection.Fields.Add(&core.TextField{Name: "avatar"})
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

	// 5. chat_messages (for persistent message storage)
	messageCollection, err := app.FindCollectionByNameOrId("chat_messages")
	if err != nil {
		messageCollection = core.NewBaseCollection("chat_messages")
		messageCollection.Fields.Add(
			&core.TextField{Name: "message_id", Required: true},
			&core.TextField{Name: "channel", Required: true},
			&core.TextField{Name: "nickname"}, // Required only for guest users
			&core.TextField{Name: "user_id"},  // Required for registered users
			&core.TextField{Name: "content", Required: true},
			&core.DateField{Name: "timestamp", Required: true},
			&core.NumberField{Name: "nats_sequence"},
			&core.TextField{Name: "pubkey"},           // Message signer's public key
			&core.TextField{Name: "signature"},        // Message signature
			&core.BoolField{Name: "archived"},         // Flag for archived messages
			&core.TextField{Name: "archive_location"}, // S3/WebDAV path if archived
			&core.BoolField{Name: "edited"},           // Flag for edited messages
			&core.DateField{Name: "edited_at"},        // Last edit timestamp
			&core.RelationField{
				Name:          "attachments",
				CollectionId:  attachmentCollection.Id,
				CascadeDelete: false,
				MaxSelect:     10, // Allow up to 10 attachments per message
			},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance
		messageCollection.Indexes = []string{
			"CREATE INDEX idx_chat_messages_channel ON chat_messages (channel)",
			"CREATE INDEX idx_chat_messages_timestamp ON chat_messages (timestamp)",
			"CREATE INDEX idx_chat_messages_archived ON chat_messages (archived)",
			"CREATE UNIQUE INDEX idx_chat_messages_message_id ON chat_messages (message_id)",
		}

		if err := app.Save(messageCollection); err != nil {
			return err
		}
		log.Println("Created collection: chat_messages")
	} else {
		// Update existing collection to add new fields if missing
		needsUpdate := false
		if messageCollection.Fields.GetByName("pubkey") == nil {
			messageCollection.Fields.Add(&core.TextField{Name: "pubkey"})
			needsUpdate = true
		}
		if messageCollection.Fields.GetByName("signature") == nil {
			messageCollection.Fields.Add(&core.TextField{Name: "signature"})
			needsUpdate = true
		}
		if messageCollection.Fields.GetByName("edited") == nil {
			messageCollection.Fields.Add(&core.BoolField{Name: "edited"})
			needsUpdate = true
		}
		if messageCollection.Fields.GetByName("edited_at") == nil {
			messageCollection.Fields.Add(&core.DateField{Name: "edited_at"})
			needsUpdate = true
		}
		if messageCollection.Fields.GetByName("attachments") == nil {
			messageCollection.Fields.Add(&core.RelationField{
				Name:          "attachments",
				CollectionId:  attachmentCollection.Id,
				CascadeDelete: false,
				MaxSelect:     10,
			})
			needsUpdate = true
		}
		if messageCollection.Fields.GetByName("user_id") == nil {
			messageCollection.Fields.Add(&core.TextField{Name: "user_id"})
			needsUpdate = true
		}
		// Make nickname optional if it was required
		if nicknameField := messageCollection.Fields.GetByName("nickname"); nicknameField != nil {
			if tf, ok := nicknameField.(*core.TextField); ok && tf.Required {
				tf.Required = false
				needsUpdate = true
			}
		}

		if needsUpdate {
			if err := app.Save(messageCollection); err != nil {
				return err
			}
			log.Println("Updated collection: chat_messages (added pubkey, signature, editing, user_id and attachment fields)")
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

	// 13. federated_sites (for managing federated server connections)
	federatedSiteCollection, err := app.FindCollectionByNameOrId("federated_sites")
	if err != nil {
		federatedSiteCollection = core.NewBaseCollection("federated_sites")
		federatedSiteCollection.Fields.Add(
			&core.TextField{Name: "name", Required: true}, // Site name (e.g., "litmsg.local")
			&core.TextField{Name: "description"},
			&core.BoolField{Name: "enabled"},                            // Whether federation is enabled for this site
			&core.BoolField{Name: "auto_connect"},                       // Whether to auto-connect on startup
			&core.TextField{Name: "connection_urls"},                    // JSON array of connection URLs
			&core.NumberField{Name: "connect_timeout"},                  // Connection timeout in seconds
			&core.NumberField{Name: "max_reconnects"},                   // Maximum reconnection attempts
			&core.AutodateField{Name: "last_connected", OnUpdate: true}, // Last successful connection time
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add unique index for site name
		federatedSiteCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_federated_sites_name ON federated_sites (name)",
		}

		if err := app.Save(federatedSiteCollection); err != nil {
			return err
		}
		log.Println("Created collection: federated_sites")
	}

	// Create default instance if empty
	total, err := app.CountRecords("nats_instances")
	if err == nil && total == 0 {
		record := core.NewRecord(instanceCollection)
		record.Set("name", "default")
		record.Set("host", "0.0.0.0")
		record.Set("port", 4222)
		record.Set("http_port", 8222)
		record.Set("enable_jetstream", true)
		record.Set("store_dir", "pb_data/nats_stream")
		record.Set("enabled", true)

		if err := app.Save(record); err != nil {
			log.Printf("Failed to create default nats instance: %v", err)
		} else {
			log.Println("Created default nats instance record")
		}
	}

	// 14. private_conversations (for DM and group chats)
	privateConvCollection, err := app.FindCollectionByNameOrId("private_conversations")
	if err != nil {
		privateConvCollection = core.NewBaseCollection("private_conversations")
		privateConvCollection.Fields.Add(
			&core.TextField{Name: "name", Required: false}, // Group name, null for DM
			&core.SelectField{
				Name:      "type",
				Values:    []string{"dm", "group"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.TextField{Name: "description", Required: false},
			&core.TextField{Name: "avatar", Required: false},
			&core.NumberField{Name: "max_members", Required: true}, // Maximum members
			&core.NumberField{Name: "member_count"},                // Current member count
			&core.RelationField{
				Name:          "created_by",
				CollectionId:  chatUserCollection.Id,
				CascadeDelete: false,
				MaxSelect:     1,
				Required:      true,
			},
			&core.BoolField{Name: "active", Required: true}, // Whether conversation is active
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance
		privateConvCollection.Indexes = []string{
			"CREATE INDEX idx_private_conversations_type ON private_conversations (type)",
			"CREATE INDEX idx_private_conversations_created_by ON private_conversations (created_by)",
			"CREATE INDEX idx_private_conversations_active ON private_conversations (active)",
			"CREATE INDEX idx_private_conversations_updated ON private_conversations (updated)",
		}

		if err := app.Save(privateConvCollection); err != nil {
			return err
		}
		log.Println("Created collection: private_conversations")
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
			&core.SelectField{
				Name:      "role",
				Values:    []string{"owner", "admin", "member"},
				MaxSelect: 1,
				Required:  true,
			},
			&core.TextField{Name: "nickname", Required: false}, // User's nickname in this conversation
			&core.NumberField{Name: "sort_order"},              // User's custom sort order
			&core.BoolField{Name: "muted"},                      // Whether notifications are muted (default: false)
			&core.AutodateField{Name: "joined_at", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)

		// Add indexes for better query performance
		privateConvMemberCollection.Indexes = []string{
			"CREATE UNIQUE INDEX idx_private_conv_members_conv_user ON private_conversation_members (conversation, user)",
			"CREATE INDEX idx_private_conv_members_user ON private_conversation_members (user)",
			"CREATE INDEX idx_private_conv_members_role ON private_conversation_members (role)",
		}

		if err := app.Save(privateConvMemberCollection); err != nil {
			return err
		}
		log.Println("Created collection: private_conversation_members")
	} else {
		// Update existing collection to fix muted field if it's required
		needsUpdate := false
		if mutedField := privateConvMemberCollection.Fields.GetByName("muted"); mutedField != nil {
			if bf, ok := mutedField.(*core.BoolField); ok && bf.Required {
				bf.Required = false
				needsUpdate = true
				log.Println("Updated private_conversation_members: made muted field optional")
			}
		}

		if needsUpdate {
			if err := app.Save(privateConvMemberCollection); err != nil {
				return err
			}
			log.Println("Updated collection: private_conversation_members (fixed muted field)")
		}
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
			&core.BoolField{Name: "edited", Required: true},    // Whether message is edited
			&core.DateField{Name: "edited_at", Required: false},
			&core.TextField{Name: "pubkey", Required: false},    // Message signer's public key
			&core.TextField{Name: "signature", Required: false}, // Message signature
			&core.BoolField{Name: "deleted", Required: true},    // Soft delete flag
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

	// Create default admin user if not present
	adminEmail := "admin@example.com"
	adminUsername := "admin"
	adminPassword := "password"

	userRecords, err := app.FindRecordsByFilter("users", "email = {:email}", "", 1, 0, map[string]interface{}{"email": adminEmail})
	if err != nil {
		log.Printf("Error checking for existing admin user: %v", err)
	} else if len(userRecords) == 0 {
		userCollection, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		record := core.NewRecord(userCollection)
		record.Set("email", adminEmail)
		record.Set("emailVisibility", true)
		record.Set("username", adminUsername)
		record.Set("name", "Administrator")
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
