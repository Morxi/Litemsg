package routes

import (
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/morxi/NiteChat/internal/auth"
	"github.com/morxi/NiteChat/internal/nats"
	"github.com/pocketbase/pocketbase/core"
)

// RegisterConversationRoutes registers private conversation management routes
func RegisterConversationRoutes(se *core.ServeEvent, natsManager *nats.Manager) {
	// Get user's conversations
	se.Router.GET("/api/conversations", GetUserConversations)

	// Create new conversation (DM or group)
	se.Router.POST("/api/conversations", func(e *core.RequestEvent) error {
		return CreateConversation(e, natsManager)
	})

	// Get conversation details
	se.Router.GET("/api/conversations/{id}", GetConversationDetails)

	// Update conversation (admin/owner only)
	se.Router.PATCH("/api/conversations/{id}", UpdateConversation)

	// Leave conversation
	se.Router.POST("/api/conversations/{id}/leave", LeaveConversation)

	// Add member to conversation (admin/owner only)
	se.Router.POST("/api/conversations/{id}/members", AddConversationMember)

	// Remove member from conversation (admin/owner only)
	se.Router.DELETE("/api/conversations/{id}/members/{userId}", RemoveConversationMember)

	// Get conversation members
	se.Router.GET("/api/conversations/{id}/members", GetConversationMembers)
}

// ConversationResponse represents a conversation in API responses
type ConversationResponse struct {
	ID             string                 `json:"id"`
	Name           string                 `json:"name"`
	Type           string                 `json:"type"` // "private_message" or "group"
	Description    string                 `json:"description"`
	Avatar         string                 `json:"avatar"`
	MaxMembers     int                    `json:"max_members"`
	MemberCount    int                    `json:"member_count"`
	Active         bool                   `json:"active"`
	Created        time.Time              `json:"created"`
	Updated        time.Time              `json:"updated"`
	LastMessage    *MessageInfo           `json:"last_message,omitempty"`
	Members        []ConversationMember   `json:"members,omitempty"`
	TargetUser     *map[string]interface{} `json:"target_user,omitempty"` // For private_message conversations
	UnreadCount    int                    `json:"unread_count"`
	UserRole       string                 `json:"user_role"`
	Muted          bool                   `json:"muted"`
}

type ConversationMember struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	Nickname  string    `json:"nickname"`
	Avatar    string    `json:"avatar"`
	Role      string    `json:"role"`
	SortOrder int       `json:"sort_order"`
	Muted     bool      `json:"muted"`
	JoinedAt  time.Time `json:"joined_at"`
}

type MessageInfo struct {
	ID        string    `json:"id"`
	Content   string    `json:"content"`
	Timestamp time.Time `json:"timestamp"`
	SenderID  string    `json:"sender_id"`
	Sender    string    `json:"sender"`
}

type CreateConversationRequest struct {
	Name        string   `json:"name"`
	Type        string   `json:"type"` // "private_message" or "group"
	Description string   `json:"description"`
	UserIDs     []string `json:"user_ids"` // For private_message: [target_user_id], for group: [user1, user2, ...]
	MaxMembers  int      `json:"max_members"`
}

// GetUserConversations returns all conversations for the authenticated user
// @Summary Get user conversations
// @Description Get all private conversations (private_messages and groups) for the authenticated user
// @Tags conversations
// @Accept json
// @Produce json
// @Success 200 {object} object{conversations=[]ConversationResponse}
// @Failure 401 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/conversations [get]
func GetUserConversations(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	// Get user's conversation memberships
	memberships, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"user = {:user}",
		"-updated",
		0, 0,
		map[string]interface{}{"user": authUser.Id},
	)
	if err != nil {
		return e.InternalServerError("Failed to fetch conversations", err)
	}

	conversations := make([]ConversationResponse, 0, len(memberships))

	for _, membership := range memberships {
		conversationID := membership.GetString("conversation")
		conversation, err := e.App.FindRecordById("private_conversations", conversationID)
		if err != nil || !conversation.GetBool("active") {
			continue // Skip if conversation not found or inactive
		}

		memberCount := conversation.GetInt("member_count")
		userRole := membership.GetString("role")
		muted := membership.GetBool("muted")

		// Get last message for this conversation
		var lastMessage *MessageInfo
		lastMsgRecords, err := e.App.FindRecordsByFilter(
			"private_messages",
			"conversation_id = {:conversation_id} && deleted = false",
			"-timestamp",
			1, 0,
			map[string]interface{}{"conversation_id": conversationID},
		)
		if err == nil && len(lastMsgRecords) > 0 {
			msg := lastMsgRecords[0]
			senderRecord, _ := e.App.FindRecordById("chat_users", msg.GetString("sender"))
			senderName := "Unknown"
			if senderRecord != nil {
				senderName = senderRecord.GetString("nickname")
			}

			lastMessage = &MessageInfo{
				ID:        msg.GetString("message_id"),
				Content:   msg.GetString("content"),
				Timestamp: msg.GetDateTime("timestamp").Time(),
				SenderID:  msg.GetString("sender"),
				Sender:    senderName,
			}
		}

		convResponse := ConversationResponse{
			ID:          conversation.Id,
			Name:        conversation.GetString("name"),
			Type:        conversation.GetString("type"),
			Description: conversation.GetString("description"),
			Avatar:      conversation.GetString("avatar"),
			MaxMembers:  conversation.GetInt("max_members"),
			MemberCount: memberCount,
			Active:      conversation.GetBool("active"),
			Created:     conversation.GetDateTime("created").Time(),
			Updated:     conversation.GetDateTime("updated").Time(),
			LastMessage: lastMessage,
			UnreadCount: 0, // TODO: Implement unread count tracking
			UserRole:    userRole,
			Muted:       muted,
		}

		// For private_message conversations, show the other user's info
		if conversation.GetString("type") == "private_message" {
			// Get the other user in the private message
			conversationMemberships, _ := e.App.FindRecordsByFilter(
				"private_conversation_members",
				"conversation = {:conversation} && user != {:user}",
				"",
				1, 0,
				map[string]interface{}{
					"conversation": conversation.Id,
					"user":         authUser.Id,
				},
			)

			if len(conversationMemberships) > 0 {
				otherUserID := conversationMemberships[0].GetString("user")
				otherUser, _ := e.App.FindRecordById("chat_users", otherUserID)
				if otherUser != nil {
					convResponse.Name = otherUser.GetString("nickname") // Display as other user's nickname
					convResponse.TargetUser = &map[string]interface{}{
						"id":       otherUser.Id,
						"nickname": otherUser.GetString("nickname"),
						"avatar":   otherUser.GetString("avatar"),
					}
				}
			}
		}

		conversations = append(conversations, convResponse)
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"conversations": conversations,
		"total":         len(conversations),
	})
}

// CreateConversation creates a new private conversation
// @Summary Create conversation
// @Description Create a new private conversation (private_message or group)
// @Tags conversations
// @Accept json
// @Produce json
// @Param request body CreateConversationRequest true "Conversation details"
// @Success 201 {object} ConversationResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 404 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Security ApiKeyAuth
// @Router /api/conversations [post]
func CreateConversation(e *core.RequestEvent, natsManager *nats.Manager) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	var req CreateConversationRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	// Validate request
	if req.Type == "" {
		return e.BadRequestError("Conversation type is required", nil)
	}
	if req.Type != "private_message" && req.Type != "group" {
		return e.BadRequestError("Conversation type must be 'private_message' or 'group'", nil)
	}

	// For private_message conversations
	if req.Type == "private_message" {
		if len(req.UserIDs) != 1 {
			return e.BadRequestError("Private message conversations must have exactly one target user", nil)
		}

		targetUserID := req.UserIDs[0]
		if targetUserID == authUser.Id {
			return e.BadRequestError("Cannot create private message with yourself", nil)
		}

		// Check if target user exists
		targetUser, err := e.App.FindRecordById("chat_users", targetUserID)
		if err != nil {
			return e.NotFoundError("Target user not found", err)
		}

		// Check if private message already exists between these users
		existingConversations, err := e.App.FindRecordsByFilter(
			"private_conversations",
			"type = 'private_message'",
			"",
			0, 0,
			nil,
		)
		if err == nil {
			for _, conv := range existingConversations {
				// Check if both users are members of this conversation
				authMembership, _ := e.App.FindFirstRecordByData(
					"private_conversation_members",
					"conversation && user",
					conv.Id+"&&"+authUser.Id,
				)
				targetMembership, _ := e.App.FindFirstRecordByData(
					"private_conversation_members",
					"conversation && user",
					conv.Id+"&&"+targetUserID,
				)

				if authMembership != nil && targetMembership != nil {
					// Private message already exists, return it
					convResponse := ConversationResponse{
						ID:          conv.Id,
						Name:        targetUser.GetString("nickname"),
						Type:        "private_message",
						Description: conv.GetString("description"),
						MaxMembers:  2,
						MemberCount: 2,
						Active:      conv.GetBool("active"),
						Created:     conv.GetDateTime("created").Time(),
						Updated:     conv.GetDateTime("updated").Time(),
						UserRole:    authMembership.GetString("role"),
						TargetUser: &map[string]interface{}{
							"id":       targetUser.Id,
							"nickname": targetUser.GetString("nickname"),
							"avatar":   targetUser.GetString("avatar"),
						},
					}
					return e.JSON(http.StatusOK, convResponse)
				}
			}
		}

		// Create new private message conversation
		return createNewPrivateMessageConversation(e, natsManager, authUser, targetUser)
	}

	// For group conversations
	if len(req.UserIDs) < 1 {
		return e.BadRequestError("Group conversations must have at least one other member", nil)
	}

	maxMembers := req.MaxMembers
	if maxMembers == 0 {
		maxMembers = 50 // Default max for groups
	}

	if len(req.UserIDs)+1 > maxMembers {
		return e.BadRequestError("Too many members for group conversation", nil)
	}

	if req.Name == "" {
		return e.BadRequestError("Group conversation name is required", nil)
	}

	// Create new group conversation
	return createNewGroupConversation(e, natsManager, authUser, req)
}

// Helper function to create new private message conversation
func createNewPrivateMessageConversation(e *core.RequestEvent, natsManager *nats.Manager, authUser, targetUser *core.Record) error {
	// Create conversation record
	conversationCollection, err := e.App.FindCollectionByNameOrId("private_conversations")
	if err != nil {
		return e.InternalServerError("Failed to find conversations collection", err)
	}

	conversation := core.NewRecord(conversationCollection)
	conversation.Set("type", "private_message")
	conversation.Set("max_members", 2)
	conversation.Set("member_count", 2)
	conversation.Set("created_by", authUser.Id)
	conversation.Set("active", true)

	if err := e.App.Save(conversation); err != nil {
		return e.InternalServerError("Failed to create conversation", err)
	}

	// Add conversation members
	memberCollection, err := e.App.FindCollectionByNameOrId("private_conversation_members")
	if err != nil {
		return e.InternalServerError("Failed to find conversation members collection", err)
	}

	// Add authenticated user (as owner)
	authMember := core.NewRecord(memberCollection)
	authMember.Set("conversation", conversation.Id)
	authMember.Set("user", authUser.Id)
	authMember.Set("role", "owner")
	authMember.Set("muted", false)
	if err := e.App.Save(authMember); err != nil {
		return e.InternalServerError("Failed to add authenticated user to conversation", err)
	}

	// Add target user (as member)
	targetMember := core.NewRecord(memberCollection)
	targetMember.Set("conversation", conversation.Id)
	targetMember.Set("user", targetUser.Id)
	targetMember.Set("role", "member")
	targetMember.Set("muted", false)
	if err := e.App.Save(targetMember); err != nil {
		return e.InternalServerError("Failed to add target user to conversation", err)
	}

	// Send system message
	messageID := uuid.New().String()
	messageCollection, err := e.App.FindCollectionByNameOrId("private_messages")
	if err == nil {
		systemMsg := core.NewRecord(messageCollection)
		systemMsg.Set("conversation_id", conversation.Id)
		systemMsg.Set("message_id", messageID)
		systemMsg.Set("sender", authUser.Id)
		systemMsg.Set("content", fmt.Sprintf("Private message started with %s", targetUser.GetString("nickname")))
		systemMsg.Set("message_type", "system")
		systemMsg.Set("timestamp", time.Now().UTC())
		systemMsg.Set("edited", false)
		systemMsg.Set("deleted", false)
		e.App.Save(systemMsg)
	}

	// Return the created conversation
	convResponse := ConversationResponse{
		ID:          conversation.Id,
		Name:        targetUser.GetString("nickname"),
		Type:        "private_message",
		Description: "",
		MaxMembers:  2,
		MemberCount: 2,
		Active:      true,
		Created:     conversation.GetDateTime("created").Time(),
		Updated:     conversation.GetDateTime("updated").Time(),
		UserRole:    "owner",
		TargetUser: &map[string]interface{}{
			"id":       targetUser.Id,
			"nickname": targetUser.GetString("nickname"),
			"avatar":   targetUser.GetString("avatar"),
		},
	}

	return e.JSON(http.StatusCreated, convResponse)
}

// Helper function to create new group conversation
func createNewGroupConversation(e *core.RequestEvent, natsManager *nats.Manager, authUser *core.Record, req CreateConversationRequest) error {
	// Create conversation record
	conversationCollection, err := e.App.FindCollectionByNameOrId("private_conversations")
	if err != nil {
		return e.InternalServerError("Failed to find conversations collection", err)
	}

	conversation := core.NewRecord(conversationCollection)
	conversation.Set("name", req.Name)
	conversation.Set("type", "group")
	conversation.Set("description", req.Description)
	conversation.Set("max_members", req.MaxMembers)
	conversation.Set("member_count", len(req.UserIDs)+1) // +1 for creator
	conversation.Set("created_by", authUser.Id)
	conversation.Set("active", true)

	if err := e.App.Save(conversation); err != nil {
		return e.InternalServerError("Failed to create conversation", err)
	}

	// Add conversation members
	memberCollection, err := e.App.FindCollectionByNameOrId("private_conversation_members")
	if err != nil {
		return e.InternalServerError("Failed to find conversation members collection", err)
	}

	// Add authenticated user (as owner)
	authMember := core.NewRecord(memberCollection)
	authMember.Set("conversation", conversation.Id)
	authMember.Set("user", authUser.Id)
	authMember.Set("role", "owner")
	authMember.Set("muted", false)
	if err := e.App.Save(authMember); err != nil {
		return e.InternalServerError("Failed to add authenticated user to conversation", err)
	}

	// Add other users
	for _, userID := range req.UserIDs {
		user, err := e.App.FindRecordById("chat_users", userID)
		if err != nil {
			continue // Skip invalid users, but don't fail the whole operation
		}

		member := core.NewRecord(memberCollection)
		member.Set("conversation", conversation.Id)
		member.Set("user", user.Id)
		member.Set("role", "member")
		member.Set("muted", false)
		if err := e.App.Save(member); err != nil {
			log.Printf("Failed to add user %s to conversation: %v", user.Id, err)
		}
	}

	// Send system message
	messageID := uuid.New().String()
	messageCollection, err := e.App.FindCollectionByNameOrId("private_messages")
	if err == nil {
		systemMsg := core.NewRecord(messageCollection)
		systemMsg.Set("conversation_id", conversation.Id)
		systemMsg.Set("message_id", messageID)
		systemMsg.Set("sender", authUser.Id)
		systemMsg.Set("content", fmt.Sprintf("Group conversation '%s' started", req.Name))
		systemMsg.Set("message_type", "system")
		systemMsg.Set("timestamp", time.Now().UTC())
		systemMsg.Set("edited", false)
		systemMsg.Set("deleted", false)
		e.App.Save(systemMsg)
	}

	// Return the created conversation
	convResponse := ConversationResponse{
		ID:          conversation.Id,
		Name:        req.Name,
		Type:        "group",
		Description: req.Description,
		MaxMembers:  req.MaxMembers,
		MemberCount: len(req.UserIDs) + 1,
		Active:      true,
		Created:     conversation.GetDateTime("created").Time(),
		Updated:     conversation.GetDateTime("updated").Time(),
		UserRole:    "owner",
	}

	return e.JSON(http.StatusCreated, convResponse)
}

// GetConversationDetails returns details of a specific conversation
func GetConversationDetails(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	conversationID := e.Request.PathValue("id")
	if conversationID == "" {
		return e.BadRequestError("Conversation ID is required", nil)
	}

	// Check if user is a member of this conversation
	membership, err := e.App.FindFirstRecordByData(
		"private_conversation_members",
		"conversation && user",
		conversationID+"&&"+authUser.Id,
	)
	if err != nil {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	// Get conversation details
	conversation, err := e.App.FindRecordById("private_conversations", conversationID)
	if err != nil {
		return e.NotFoundError("Conversation not found", err)
	}

	// Get all members
	members, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"conversation = {:conversation}",
		"-created",
		0, 0,
		map[string]interface{}{"conversation": conversationID},
	)
	if err != nil {
		return e.InternalServerError("Failed to fetch conversation members", err)
	}

	memberDetails := make([]ConversationMember, 0, len(members))
	for _, m := range members {
		user, err := e.App.FindRecordById("chat_users", m.GetString("user"))
		if err != nil {
			continue
		}

		memberDetails = append(memberDetails, ConversationMember{
			ID:        m.Id,
			UserID:    user.Id,
			Nickname:  user.GetString("nickname"),
			Avatar:    user.GetString("avatar"),
			Role:      m.GetString("role"),
			SortOrder: m.GetInt("sort_order"),
			Muted:     m.GetBool("muted"),
			JoinedAt:  m.GetDateTime("joined_at").Time(),
		})
	}

	convResponse := ConversationResponse{
		ID:          conversation.Id,
		Name:        conversation.GetString("name"),
		Type:        conversation.GetString("type"),
		Description: conversation.GetString("description"),
		Avatar:      conversation.GetString("avatar"),
		MaxMembers:  conversation.GetInt("max_members"),
		MemberCount: conversation.GetInt("member_count"),
		Active:      conversation.GetBool("active"),
		Created:     conversation.GetDateTime("created").Time(),
		Updated:     conversation.GetDateTime("updated").Time(),
		Members:     memberDetails,
		UserRole:    membership.GetString("role"),
		Muted:       membership.GetBool("muted"),
	}

	// For private_message conversations, show the other user's info
	if conversation.GetString("type") == "private_message" {
		for _, member := range memberDetails {
			if member.UserID != authUser.Id {
				convResponse.Name = member.Nickname
				convResponse.TargetUser = &map[string]interface{}{
					"id":       member.UserID,
					"nickname": member.Nickname,
					"avatar":   member.Avatar,
				}
				break
			}
		}
	}

	return e.JSON(http.StatusOK, convResponse)
}

// UpdateConversation updates conversation details (admin/owner only)
func UpdateConversation(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	conversationID := e.Request.PathValue("id")
	if conversationID == "" {
		return e.BadRequestError("Conversation ID is required", nil)
	}

	// Check if user is admin/owner of this conversation
	authMembership, err := e.App.FindFirstRecordByData(
		"private_conversation_members",
		"conversation && user",
		conversationID+"&&"+authUser.Id,
	)
	if err != nil {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	if authMembership.GetString("role") != "owner" && authMembership.GetString("role") != "admin" {
		return e.ForbiddenError("Only owners and admins can update conversations", nil)
	}

	// Get conversation details
	conversation, err := e.App.FindRecordById("private_conversations", conversationID)
	if err != nil {
		return e.NotFoundError("Conversation not found", err)
	}

	// Parse update data
	var req struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Avatar      string `json:"avatar"`
	}
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	// Update fields if provided
	if req.Name != "" {
		conversation.Set("name", req.Name)
	}
	if req.Description != "" {
		conversation.Set("description", req.Description)
	}
	if req.Avatar != "" {
		conversation.Set("avatar", req.Avatar)
	}

	if err := e.App.Save(conversation); err != nil {
		return e.InternalServerError("Failed to update conversation", err)
	}

	return e.JSON(http.StatusOK, map[string]string{
		"message": "Conversation updated successfully",
	})
}

// LeaveConversation allows a user to leave a conversation
func LeaveConversation(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	conversationID := e.Request.PathValue("id")
	if conversationID == "" {
		return e.BadRequestError("Conversation ID is required", nil)
	}

	// Find user's membership
	membership, err := e.App.FindFirstRecordByData(
		"private_conversation_members",
		"conversation && user",
		conversationID+"&&"+authUser.Id,
	)
	if err != nil {
		return e.NotFoundError("You are not a member of this conversation", nil)
	}

	// Get conversation details
	conversation, err := e.App.FindRecordById("private_conversations", conversationID)
	if err != nil {
		return e.NotFoundError("Conversation not found", err)
	}

	// For private_message conversations, just remove the user
	if conversation.GetString("type") == "private_message" {
		if err := e.App.Delete(membership); err != nil {
			return e.InternalServerError("Failed to leave conversation", err)
		}

		return e.JSON(http.StatusOK, map[string]string{
			"message": "Left private message conversation successfully",
		})
	}

	// For group conversations, check if user is the only owner
	if conversation.GetString("type") == "group" && membership.GetString("role") == "owner" {
		// Count other owners
		otherOwners, err := e.App.FindRecordsByFilter(
			"private_conversation_members",
			"conversation = {:conversation} && user != {:user} && role = 'owner'",
			"",
			0, 0,
			map[string]interface{}{
				"conversation": conversationID,
				"user":         authUser.Id,
			},
		)
		if err == nil && len(otherOwners) == 0 {
			return e.BadRequestError("Cannot leave group conversation - you are the only owner. Transfer ownership first.", nil)
		}
	}

	// Remove user from conversation
	if err := e.App.Delete(membership); err != nil {
		return e.InternalServerError("Failed to leave conversation", err)
	}

	// Update member count
	currentCount := conversation.GetInt("member_count")
	if currentCount > 0 {
		conversation.Set("member_count", currentCount-1)
		e.App.Save(conversation)
	}

	return e.JSON(http.StatusOK, map[string]string{
		"message": "Left conversation successfully",
	})
}

// AddConversationMember adds a member to a conversation (admin/owner only)
func AddConversationMember(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	conversationID := e.Request.PathValue("id")
	if conversationID == "" {
		return e.BadRequestError("Conversation ID is required", nil)
	}

	// Check if user is admin/owner of this conversation
	membership, err := e.App.FindFirstRecordByData(
		"private_conversation_members",
		"conversation && user",
		conversationID+"&&"+authUser.Id,
	)
	if err != nil {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	if membership.GetString("role") != "owner" && membership.GetString("role") != "admin" {
		return e.ForbiddenError("Only owners and admins can add members", nil)
	}

	// Parse request
	var req struct {
		UserID string `json:"user_id"`
		Role   string `json:"role"`
	}
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid request body", err)
	}

	if req.UserID == "" {
		return e.BadRequestError("User ID is required", nil)
	}

	// Check if target user exists
	targetUser, err := e.App.FindRecordById("chat_users", req.UserID)
	if err != nil {
		return e.NotFoundError("Target user not found", err)
	}

	// Get conversation details
	conversation, err := e.App.FindRecordById("private_conversations", conversationID)
	if err != nil {
		return e.NotFoundError("Conversation not found", err)
	}

	// Check if conversation is full
	if conversation.GetInt("member_count") >= conversation.GetInt("max_members") {
		return e.BadRequestError("Conversation is full", nil)
	}

	// Check if user is already a member
	existingMembership, _ := e.App.FindFirstRecordByData(
		"private_conversation_members",
		"conversation && user",
		conversationID+"&&"+req.UserID,
	)
	if existingMembership != nil {
		return e.BadRequestError("User is already a member of this conversation", nil)
	}

	// Validate role
	if req.Role == "" {
		req.Role = "member" // Default role
	}
	if req.Role != "owner" && req.Role != "admin" && req.Role != "member" {
		return e.BadRequestError("Invalid role", nil)
	}

	// Add member
	memberCollection, err := e.App.FindCollectionByNameOrId("private_conversation_members")
	if err != nil {
		return e.InternalServerError("Failed to find conversation members collection", err)
	}

	newMember := core.NewRecord(memberCollection)
	newMember.Set("conversation", conversationID)
	newMember.Set("user", req.UserID)
	newMember.Set("role", req.Role)
	newMember.Set("muted", false)

	if err := e.App.Save(newMember); err != nil {
		return e.InternalServerError("Failed to add member to conversation", err)
	}

	// Update member count
	currentCount := conversation.GetInt("member_count")
	conversation.Set("member_count", currentCount+1)
	e.App.Save(conversation)

	return e.JSON(http.StatusOK, map[string]interface{}{
		"message": "Member added successfully",
		"user": map[string]interface{}{
			"id":       targetUser.Id,
			"nickname": targetUser.GetString("nickname"),
			"avatar":   targetUser.GetString("avatar"),
		},
		"role": req.Role,
	})
}

// RemoveConversationMember removes a member from a conversation (admin/owner only)
func RemoveConversationMember(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	conversationID := e.Request.PathValue("id")
	userID := e.Request.PathValue("userId")

	if conversationID == "" || userID == "" {
		return e.BadRequestError("Conversation ID and User ID are required", nil)
	}

	// Check if user is admin/owner of this conversation
	authMembership, err := e.App.FindFirstRecordByData(
		"private_conversation_members",
		"conversation && user",
		conversationID+"&&"+authUser.Id,
	)
	if err != nil {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	if authMembership.GetString("role") != "owner" && authMembership.GetString("role") != "admin" {
		return e.ForbiddenError("Only owners and admins can remove members", nil)
	}

	// Find target membership
	targetMembership, err := e.App.FindFirstRecordByData(
		"private_conversation_members",
		"conversation && user",
		conversationID+"&&"+userID,
	)
	if err != nil {
		return e.NotFoundError("Target user is not a member of this conversation", nil)
	}

	// Get conversation details
	conversation, err := e.App.FindRecordById("private_conversations", conversationID)
	if err != nil {
		return e.NotFoundError("Conversation not found", err)
	}

	// Cannot remove owners unless you're also an owner
	if targetMembership.GetString("role") == "owner" && authMembership.GetString("role") != "owner" {
		return e.ForbiddenError("Only owners can remove other owners", nil)
	}

	// Remove member
	if err := e.App.Delete(targetMembership); err != nil {
		return e.InternalServerError("Failed to remove member from conversation", err)
	}

	// Update member count
	currentCount := conversation.GetInt("member_count")
	if currentCount > 0 {
		conversation.Set("member_count", currentCount-1)
		e.App.Save(conversation)
	}

	return e.JSON(http.StatusOK, map[string]string{
		"message": "Member removed successfully",
	})
}

// GetConversationMembers returns all members of a conversation
func GetConversationMembers(e *core.RequestEvent) error {
	if err := auth.VerifySignature(e.App)(e); err != nil {
		return err
	}

	// Get authenticated user
	authUser, err := auth.GetAuthenticatedUser(e)
	if err != nil {
		return e.UnauthorizedError("Authentication required", err)
	}

	conversationID := e.Request.PathValue("id")
	if conversationID == "" {
		return e.BadRequestError("Conversation ID is required", nil)
	}

	// Check if user is a member of this conversation
	_, err = e.App.FindFirstRecordByData(
		"private_conversation_members",
		"conversation && user",
		conversationID+"&&"+authUser.Id,
	)
	if err != nil {
		return e.ForbiddenError("You are not a member of this conversation", nil)
	}

	// Get all members
	members, err := e.App.FindRecordsByFilter(
		"private_conversation_members",
		"conversation = {:conversation}",
		"-joined_at",
		0, 0,
		map[string]interface{}{"conversation": conversationID},
	)
	if err != nil {
		return e.InternalServerError("Failed to fetch conversation members", err)
	}

	memberDetails := make([]ConversationMember, 0, len(members))
	for _, m := range members {
		user, err := e.App.FindRecordById("chat_users", m.GetString("user"))
		if err != nil {
			continue
		}

		memberDetails = append(memberDetails, ConversationMember{
			ID:        m.Id,
			UserID:    user.Id,
			Nickname:  user.GetString("nickname"),
			Avatar:    user.GetString("avatar"),
			Role:      m.GetString("role"),
			SortOrder: m.GetInt("sort_order"),
			Muted:     m.GetBool("muted"),
			JoinedAt:  m.GetDateTime("joined_at").Time(),
		})
	}

	return e.JSON(http.StatusOK, map[string]interface{}{
		"members": memberDetails,
		"total":   len(memberDetails),
	})
}