# Message Permissions - 消息权限控制

## 功能概述

实现了消息的权限控制，确保每个用户只能编辑和删除自己发布的消息。

## 实现细节

### 前端验证 (Frontend Validation)

#### 1. 右键菜单权限检查
在 `Dashboard.tsx` 的 `handleMessageContextMenu` 函数中添加了验证：

```typescript
const handleMessageContextMenu = (e: React.MouseEvent, message: Message) => {
    e.preventDefault();
    
    // Only allow editing for persistent channels
    const channel = channels.find(c => c.id === selectedChannel);
    if (!channel?.persist_messages) return;
    
    // Only allow editing/deleting own messages
    if (message.nickname !== nickname) return;
    
    setMessageContextMenu({
        x: e.clientX,
        y: e.clientY,
        message
    });
};
```

**功能说明：**
- 检查消息是否来自持久化频道
- 验证消息的 `nickname` 是否与当前用户的 `nickname` 匹配
- 只有消息发送者才能看到右键菜单（编辑/删除选项）

#### 2. 编辑消息请求
在 `handleEditMessage` 函数中，发送当前用户的 nickname 用于后端验证：

```typescript
body: JSON.stringify({
    content: editMessageContent.trim(),
    nickname: nickname, // Send current user's nickname for verification
})
```

#### 3. 删除消息请求
在 `handleDeleteMessage` 函数中，同样发送 nickname：

```typescript
body: JSON.stringify({
    nickname: nickname, // Send current user's nickname for verification
})
```

### 后端验证 (Backend Validation)

#### 1. 编辑消息 API (`PATCH /api/messages/{messageId}`)
在 `routes.go` 中添加了服务器端验证：

```go
// Parse update data
data := struct {
    Content  string `json:"content"`
    Nickname string `json:"nickname"`
}{}

// Verify that the user editing the message is the original sender
if data.Nickname != record.GetString("nickname") {
    return e.ForbiddenError("You can only edit your own messages", nil)
}
```

#### 2. 删除消息 API (`DELETE /api/messages/{messageId}`)
同样添加了验证逻辑：

```go
// Parse request body for nickname verification
data := struct {
    Nickname string `json:"nickname"`
}{}

// Verify that the user deleting the message is the original sender
if data.Nickname != record.GetString("nickname") {
    return e.ForbiddenError("You can only delete your own messages", nil)
}
```

## 安全机制

### 多层保护
1. **前端 UI 层**: 只为消息发送者显示编辑/删除选项
2. **前端请求层**: 在请求中包含用户身份信息
3. **后端 API 层**: 验证请求者身份与消息发送者是否匹配

### 错误处理
- 前端显示友好的错误提示（alert）
- 后端返回 403 Forbidden 错误，附带明确的错误信息
- 所有错误都会记录到控制台便于调试

## 用户体验

### 行为变化
- **自己的消息**: 右键点击显示"编辑"和"删除"选项
- **他人的消息**: 右键点击无反应（不显示菜单）
- **临时频道**: 所有消息都不能编辑或删除（只有持久化频道支持）

### 视觉反馈
- 权限不足时会显示 alert 提示
- 操作成功后消息会通过 NATS 实时更新

## 限制说明

由于当前系统使用 nickname（存储在 localStorage）作为用户身份标识，理论上可以被绕过：
- 用户可以修改 localStorage 中的 nickname
- 后端验证基于请求中的 nickname 字段

**建议改进：**
如果需要更强的安全性，应该：
1. 实现真正的用户认证系统
2. 使用 JWT 或 session token
3. 在后端维护用户会话状态

## 测试建议

1. **正常流程测试**:
   - 用户 A 发送消息
   - 用户 A 右键点击自己的消息，应该看到编辑/删除选项
   - 用户 A 可以成功编辑和删除消息

2. **权限限制测试**:
   - 用户 B 右键点击用户 A 的消息，不应该看到任何菜单
   - 如果用户 B 通过其他方式尝试编辑/删除，后端应返回 403 错误

3. **频道类型测试**:
   - 在临时频道中，任何用户都不能编辑或删除消息
   - 在持久化频道中，用户可以编辑/删除自己的消息

## 相关文件

- `frontend/src/pages/Dashboard.tsx` - 前端权限控制逻辑
- `internal/api/routes.go` - 后端权限验证逻辑

