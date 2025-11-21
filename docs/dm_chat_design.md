# LiteMsg 用户私聊功能设计文档

## 概述

本文档设计LiteMsg的用户私聊功能，包括：
- 一对一私聊 (Direct Message - DM)
- 群聊 (Group Chat)
- 用户邀请机制

## 数据库模型设计

### 1. 私聊会话表 (private_conversations)

```go
collection := core.NewBaseCollection("private_conversations")
collection.Fields.Add(
    &core.TextField{Name: "name", Required: false}, // 群聊名称，私聊时为空
    &core.TextField{Name: "type", Required: true}, // "dm" | "group"
    &core.TextField{Name: "description", Required: false}, // 群聊描述
    &core.TextField{Name: "avatar", Required: false}, // 群聊头像
    &core.NumberField{Name: "max_members", Required: true}, // 最大成员数
    &core.NumberField{Name: "member_count"}, // 当前成员数
    &core.TextField{Name: "created_by", Required: true}, // 创建者用户ID
    &core.BoolField{Name: "active", Required: true}, // 会话是否激活
    &core.AutodateField{Name: "created", OnCreate: true},
    &core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
)
```

### 2. 私聊成员表 (private_conversation_members)

```go
collection := core.NewBaseCollection("private_conversation_members")
collection.Fields.Add(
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
    &core.TextField{Name: "nickname", Required: false}, // 用户在群聊中的昵称
    &core.NumberField{Name: "sort_order"}, // 用户自定义排序
    &core.BoolField{Name: "muted", Required: true}, // 是否静音
    &core.AutodateField{Name: "joined_at", OnCreate: true},
    &core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
)
```

### 3. 私聊消息表 (private_messages)

```go
collection := core.NewBaseCollection("private_messages")
collection.Fields.Add(
    &core.TextField{Name: "conversation_id", Required: true},
    &core.TextField{Name: "message_id", Required: true}, // 唯一消息ID
    &core.TextField{Name: "sender_id", Required: true}, // 发送者用户ID
    &core.TextField{Name: "content", Required: true},
    &core.TextField{Name: "message_type", Required: true}, // "text" | "image" | "file" | "system"
    &core.JSONField{Name: "attachments", MaxSize: 2048}, // 附件信息
    &core.DateField{Name: "timestamp", Required: true},
    &core.TextField{Name: "reply_to"}, // 回复的消息ID
    &core.BoolField{Name: "edited", Required: true},
    &core.DateField{Name: "edited_at"},
    &core.TextField{Name: "pubkey"}, // 消息签名
    &core.TextField{Name: "signature"}, // 数字签名
    &core.BoolField{Name: "deleted", Required: true}, // 软删除标记
    &core.AutodateField{Name: "created", OnCreate: true},
    &core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
)
```

### 4. 邀请表 (conversation_invitations)

```go
collection := core.NewBaseCollection("conversation_invitations")
collection.Fields.Add(
    &core.RelationField{
        Name:          "conversation",
        CollectionId:  privateConvCollection.Id,
        CascadeDelete: true,
        MaxSelect:     1,
        Required:      true,
    },
    &core.TextField{Name: "invite_code", Required: true}, // 邀请码
    &core.RelationField{
        Name:          "invited_by",
        CollectionId:  chatUserCollection.Id,
        MaxSelect:     1,
        Required:      true,
    },
    &core.TextField{Name: "target_user_id"}, // 特定用户邀请（可选）
    &core.NumberField{Name: "uses", Required: true}, // 已使用次数
    &core.NumberField{Name: "max_uses", Required: true}, // 最大使用次数
    &core.DateField{Name: "expires_at"}, // 过期时间
    &core.TextField{Name: "status", Required: true}, // "pending" | "accepted" | "expired" | "revoked"
    &core.AutodateField{Name: "created", OnCreate: true},
    &core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
)
```

## API 接口设计

### 1. 私聊会话管理

#### 获取用户私聊列表
```http
GET /api/users/me/conversations
Response: {
  "conversations": [
    {
      "id": "conv_123",
      "name": "Alice & Bob", // DM时显示对方昵称
      "type": "dm",
      "avatar": "avatar_url",
      "last_message": "Hello!",
      "last_message_time": "2024-01-01T12:00:00Z",
      "unread_count": 3,
      "members": [...],
      "is_muted": false
    }
  ]
}
```

#### 创建一对一私聊
```http
POST /api/conversations/dm
Body: {
  "user_id": "target_user_id"
}
```

#### 创建群聊
```http
POST /api/conversations/group
Body: {
  "name": "Group Name",
  "description": "Group Description",
  "avatar": "avatar_url",
  "max_members": 50,
  "initial_members": ["user_id1", "user_id2"]
}
```

#### 获取私聊详情
```http
GET /api/conversations/{id}
Response: {
  "id": "conv_123",
  "name": "Group Name",
  "type": "group",
  "description": "Description",
  "avatar": "avatar_url",
  "member_count": 5,
  "max_members": 50,
  "created_by": "user_123",
  "created_at": "2024-01-01T00:00:00Z",
  "members": [...]
}
```

### 2. 消息管理

#### 获取私聊消息
```http
GET /api/conversations/{id}/messages?limit=50&before=message_id
Response: {
  "messages": [...],
  "has_more": true
}
```

#### 发送私聊消息
```http
POST /api/conversations/{id}/messages
Body: {
  "content": "Hello!",
  "message_type": "text",
  "reply_to": "message_id", // 可选
  "attachments": [...] // 可选
}
```

### 3. 成员管理

#### 添加成员（群聊）
```http
POST /api/conversations/{id}/members
Body: {
  "user_ids": ["user_123", "user_456"]
}
```

#### 移除成员
```http
DELETE /api/conversations/{id}/members/{user_id}
```

#### 修改成员角色
```http
PATCH /api/conversations/{id}/members/{user_id}
Body: {
  "role": "admin"
}
```

### 4. 邀请管理

#### 创建邀请
```http
POST /api/conversations/{id}/invitations
Body: {
  "max_uses": 10,
  "expires_at": "2024-12-31T23:59:59Z",
  "target_user_id": "user_123" // 可选，针对特定用户
}
```

#### 通过邀请加入
```http
POST /api/conversations/join
Body: {
  "invite_code": "invite_123"
}
```

## 前端组件设计

### 1. 数据类型定义

```typescript
// 私聊会话类型
export type ConversationType = 'dm' | 'group';

export interface PrivateConversation {
  id: string;
  name: string | null; // DM时为空，显示对方昵称
  type: ConversationType;
  description: string | null;
  avatar: string | null;
  member_count: number;
  max_members: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  last_message?: {
    content: string;
    timestamp: string;
    sender_nickname: string;
  };
  unread_count: number;
  members: ConversationMember[];
  is_muted: boolean;
}

export interface ConversationMember {
  id: string;
  user_id: string;
  conversation_id: string;
  role: 'owner' | 'admin' | 'member';
  nickname: string | null;
  joined_at: string;
  is_muted: boolean;
  user_info: {
    id: string;
    nickname: string;
    avatar: string | null;
    is_online: boolean;
    last_seen: string;
  };
}

export interface PrivateMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  message_type: 'text' | 'image' | 'file' | 'system';
  attachments: MessageAttachment[];
  timestamp: string;
  reply_to: string | null;
  edited: boolean;
  edited_at: string | null;
  deleted: boolean;
  sender_info: {
    nickname: string;
    avatar: string | null;
  };
}
```

### 2. 组件结构

```
src/components/dm/
├── ConversationList.tsx          # 私聊会话列表
├── ConversationItem.tsx          # 私聊会话项
├── ConversationView.tsx          # 私聊会话视图
├── MessageList.tsx               # 消息列表
├── MessageItem.tsx               # 消息项
├── MessageInput.tsx              # 消息输入框
├── MemberList.tsx                # 成员列表（群聊）
├── MemberItem.tsx                # 成员项
├── CreateDMDialog.tsx            # 创建私聊对话框
├── CreateGroupDialog.tsx         # 创建群聊对话框
├── InviteMembersDialog.tsx       # 邀请成员对话框
├── ConversationSettings.tsx      # 会话设置
├── ConversationInfo.tsx          # 会话信息
└── types.ts                      # 类型定义
```

### 3. 页面集成

```
src/pages/
├── DM.tsx                         # 私聊主页面
└── Dashboard.tsx                  # 集成到主仪表板
```

## NATS 消息设计

### 1. 主题命名规范

```
# 私聊消息主题
dm.conversation.{conversation_id}.messages
dm.conversation.{conversation_id}.typing
dm.conversation.{conversation_id}.presence
dm.user.{user_id}.conversations
```

### 2. 消息格式

```typescript
// 新消息通知
interface DMMessageNotification {
  type: 'new_message';
  conversation_id: string;
  message_id: string;
  sender_id: string;
  content: string;
  timestamp: string;
}

// 用户在线状态
interface UserPresenceNotification {
  type: 'presence';
  user_id: string;
  status: 'online' | 'offline' | 'away';
  last_seen: string;
}

// 会话更新通知
interface ConversationUpdateNotification {
  type: 'conversation_update';
  conversation_id: string;
  update_type: 'member_added' | 'member_removed' | 'info_updated';
  data: any;
}
```

## 实现计划

### Phase 1: 数据库和API (后端)
1. ✅ 设计数据库模型
2. ⏳ 更新 schema.go 添加新集合
3. ⏳ 实现私聊会话管理 API
4. ⏳ 实现消息发送/接收 API
5. ⏳ 实现成员管理 API
6. ⏳ 实现邀请系统 API

### Phase 2: 前端基础组件
1. ⏳ 创建基础类型定义
2. ⏳ 实现 ConversationList 组件
3. ⏳ 实现 ConversationView 组件
4. ⏳ 实现 MessageList 和 MessageItem 组件
5. ⏳ 实现 MessageInput 组件

### Phase 3: 高级功能
1. ⏳ 实现创建私聊/群聊对话框
2. ⏳ 实现成员管理和邀请功能
3. ⏳ 实现会话设置和配置
4. ⏳ 集成 NATS 实时消息
5. ⏳ 实现消息通知和推送

### Phase 4: 优化和集成
1. ⏳ 性能优化（虚拟滚动、消息分页）
2. ⏳ 搜索功能
3. ⏳ 消息加密和安全性
4. ⏳ 移动端适配
5. ⏳ 用户体验优化

## 技术考虑

### 1. 性能
- 消息分页加载，避免一次性加载大量历史消息
- 虚拟滚动优化长列表性能
- 缓存机制减少API调用

### 2. 安全性
- 基于现有的数字签名系统
- 成员权限验证
- 消息内容安全过滤

### 3. 用户体验
- 实时消息推送
- 消息已读状态
- 用户在线状态显示
- 消息搜索功能

### 4. 可扩展性
- 支持未来添加文件分享
- 支持语音/视频通话（预留接口）
- 支持机器人集成

## 数据库迁移

需要在现有的 schema.go 中添加以下集合的创建逻辑：

1. `private_conversations` - 私聊会话
2. `private_conversation_members` - 会话成员
3. `private_messages` - 私聊消息
4. `conversation_invitations` - 会话邀请

同时需要添加相应的索引以优化查询性能。