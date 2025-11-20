# Message Retention and Admin Badge Features

## Overview
This document describes two new features added to NiteChat:
1. **Message Retention Settings** for non-persistent channels (NATS Stream configuration)
2. **Admin Badge System** to identify administrator users

## 1. Message Retention Settings

### Feature Description
When creating a new channel without persistent database storage, administrators can now configure:
- **Max Age (days)**: How long messages should be retained before automatic deletion
- **Max Messages**: Maximum number of messages to store in the stream

### Frontend Changes

#### UI Components (`frontend/src/pages/Dashboard.tsx`)
- Added state variables for retention settings:
  ```typescript
  const [maxAge, setMaxAge] = useState(7); // in days
  const [maxMsgs, setMaxMsgs] = useState(1000);
  ```
  
- Added conditional UI fields in Create Channel dialog:
  - Displays when `persistMessages` is set to `false`
  - Input for "Message Retention Time (days)" with range 1-365
  - Input for "Maximum Messages" with range 10-1,000,000
  - Helper text explaining each setting

#### API Integration (`frontend/src/lib/api.ts`)
- Updated `createChannel` function to accept optional parameters:
  ```typescript
  createChannel(
    name: string, 
    description: string, 
    persistMessages: boolean,
    maxAge?: number,
    maxMsgs?: number
  )
  ```

### Backend Changes

#### Database Schema (`internal/bootstrap/schema.go`)
- Added new fields to `channels` collection:
  - `max_age_days` (NumberField): Retention period in days
  - `max_msgs` (NumberField): Maximum message count
- Includes migration logic for existing installations

#### API Endpoints (`internal/api/routes.go`)
- Updated `POST /api/channels` endpoint to:
  - Accept `max_age_days` and `max_msgs` from request body
  - Default to 7 days and 1000 messages if not specified
  - Store values in database

#### NATS Stream Configuration (`internal/nats/streams.go`)
- Created new function `ensureStreamForChannelWithApp`:
  - Fetches channel retention settings from database
  - Configures NATS JetStream with:
    - `MaxAge`: Converted from days to duration
    - `MaxMsgsPerSubject`: Direct from database
  - Falls back to defaults if channel not found

#### Stream Management Updates
- `internal/nats/consumer.go`: Updated to use new stream creation function
- `internal/nats/client.go`: Updated channel stream initialization
- All stream creation now respects channel-specific retention settings

### Default Values
- **Max Age**: 7 days
- **Max Messages**: 1000

---

## 2. Admin Badge System

### Feature Description
Administrators are now visually identified throughout the application with a golden crown badge (👑).

### Frontend Changes

#### Storage Layer (`frontend/src/lib/crypto.ts`)
- Added `STORAGE_KEY_IS_ADMIN` constant
- Updated `saveKeys()` function to accept optional `isAdmin` parameter
- Added `getIsAdmin()` helper function
- Updated `clearKeys()` to remove admin status

#### Authentication Context (`frontend/src/context/CryptoAuthContext.tsx`)
- Added `isAdmin` to context interface:
  ```typescript
  interface CryptoAuthContextType {
    isAdmin: boolean;
    // ... other fields
  }
  ```
- `loadAuth()` now loads admin status from localStorage
- Context provider exposes `isAdmin` to all components

#### UI Updates (`frontend/src/pages/Dashboard.tsx`)
- Imported `Crown` icon from lucide-react
- Added admin badges in multiple locations:
  1. **Sidebar User Info**: Golden crown next to username
  2. **Header User Bar**: Golden crown in top-right user display
  3. Crown appears before the verified checkmark for authenticated admins

#### Registration Dialog (`frontend/src/components/RegisterDialog.tsx`)
- Updated to save `is_admin` status during registration
- Updated import key flow to fetch and save admin status from `/auth/me`

### Backend Changes

#### Database Schema (`internal/bootstrap/schema.go`)
- `chat_users` collection already includes `is_admin` field (BoolField)
- New users default to `is_admin: false`

#### Authentication (`internal/auth/register.go`)
- Updated Register response to include:
  ```json
  {
    "user_id": "...",
    "nickname": "...",
    "public_key": "...",
    "private_key": "...",
    "is_admin": false
  }
  ```

#### User Info Endpoint (`internal/auth/register.go`)
- `GetUserInfo` already returns `is_admin` status:
  ```json
  {
    "id": "...",
    "nickname": "...",
    "pubkey": "...",
    "is_admin": true/false,
    "created": "..."
  }
  ```

#### Middleware (`internal/auth/middleware.go`)
- Already stores `isAdmin` in request context
- `RequireAdmin()` middleware enforces admin-only access
- `IsAdmin()` helper function available for checking admin status

### Visual Indicators
- **Icon**: Crown (👑) from lucide-react
- **Color**: Yellow (#FFC107 - `text-yellow-500`, `fill-yellow-500`)
- **Placement**: Always appears before verified checkmark
- **Tooltip**: "Administrator"

---

## How to Use

### Setting Message Retention
1. Click "+" button to create a new channel
2. Toggle "Persist Messages to Database" to OFF
3. Two new fields will appear:
   - Set "Message Retention Time (days)" (default: 7)
   - Set "Maximum Messages" (default: 1000)
4. Click "Create Channel"

### Granting Admin Status
Admin status must be set directly in the database:
1. Access PocketBase admin panel
2. Navigate to `chat_users` collection
3. Edit user record and set `is_admin` to `true`
4. User will see admin badge on next login/page refresh

### Visual Appearance
- **Non-Admin Authenticated User**: Username + Green Checkmark (✓)
- **Admin User**: Username + Golden Crown (👑) + Green Checkmark (✓)
- **Guest User**: Username + "Guest" label

---

## Technical Notes

### NATS Stream Retention
- Uses `nats.LimitsPolicy` for retention
- `DiscardOld` policy removes oldest messages when limits reached
- Settings apply per-subject (per-channel)
- File storage used for persistence

### Admin Permission Checks
- Backend: Use `auth.RequireAdmin()` middleware for admin-only endpoints
- Backend: Check `auth.IsAdmin(e)` in handler functions
- Frontend: Check `isAdmin` from `useCryptoAuth()` hook

### Database Fields
```go
// channels collection
max_age_days: int (nullable, default 7)
max_msgs: int (nullable, default 1000)

// chat_users collection
is_admin: bool (default false)
```

---

## Testing

### Message Retention
1. Create a channel with retention set to 1 day and 10 messages
2. Send 15 messages
3. Verify only 10 messages remain (oldest discarded)
4. Wait 1 day and verify messages are deleted

### Admin Badge
1. Create a new user account
2. Verify no crown badge appears
3. Set `is_admin: true` in database
4. Refresh page and verify golden crown appears
5. Check sidebar, header, and message avatars

---

## Files Modified

### Frontend
- `frontend/src/pages/Dashboard.tsx` - UI for retention settings and admin badges
- `frontend/src/lib/api.ts` - API function signatures
- `frontend/src/lib/crypto.ts` - Storage helpers for admin status
- `frontend/src/context/CryptoAuthContext.tsx` - Auth context with admin flag
- `frontend/src/components/RegisterDialog.tsx` - Save admin status on registration

### Backend
- `internal/bootstrap/schema.go` - Database schema updates
- `internal/api/routes.go` - Channel creation endpoint
- `internal/nats/streams.go` - Stream configuration logic
- `internal/nats/consumer.go` - Consumer stream creation
- `internal/nats/client.go` - Client stream initialization
- `internal/auth/register.go` - Registration response with admin flag

---

## Future Enhancements

### Message Retention
- [ ] Allow editing retention settings for existing channels
- [ ] Display current retention settings in channel info
- [ ] Add retention statistics (messages retained vs. discarded)
- [ ] Support for custom retention policies (e.g., keep important messages)

### Admin Features
- [ ] Admin panel for user management
- [ ] Ability to promote/demote admins via UI
- [ ] Admin activity logs
- [ ] Role-based permissions (moderator, admin, super admin)
- [ ] Admin-specific context menu options
- [ ] Bulk operations for admins (delete multiple messages, etc.)

