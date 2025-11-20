# 匿名认证系统 (Ed25519)

## 概述

NiteChat 现在使用基于 Ed25519 数字签名的匿名认证系统。用户无需email/密码，只需提供昵称即可注册，系统会自动生成密钥对。

## 工作原理

### 1. 用户注册流程

1. **用户提交昵称** - 用户访问 `/register` 页面，输入昵称
2. **服务端生成密钥对** - 后端生成 Ed25519 密钥对 (公钥 + 私钥)
3. **存储与返回**:
   - 服务端保存：`nickname` + `pubkey` (公钥) + `is_admin` (管理员标记)
   - 返回给浏览器：`pubkey` + `privkey` (私钥)
4. **本地存储** - 浏览器将私钥保存在 `localStorage` 中

```
┌─────────┐         注册请求          ┌─────────┐
│ Browser │ ────────────────────────> │ Server  │
│         │      {nickname}            │         │
│         │                            │ 生成密钥对│
│         │  <────────────────────────│         │
│         │  {pubkey, privkey, ...}    └─────────┘
│ 存储    │
│ privkey │
│ in      │
│localStorage│
└─────────┘
```

### 2. 请求认证流程 (HTTP API)

每个需要认证的 HTTP 请求都包含签名：

```
1. 构造消息: METHOD|PATH|BODY|TIMESTAMP
2. 使用 privkey 签名
3. 添加 Headers:
   - X-Pubkey: <用户公钥>
   - X-Signature: <签名>
   - X-Timestamp: <时间戳>
4. 服务器验证:
   - 检查 timestamp (5分钟有效期，防重放攻击)
   - 从数据库查找用户 (通过 pubkey)
   - 使用 pubkey 验证签名
```

**签名算法**:
```
message = METHOD|PATH|BODY|TIMESTAMP
signature = ed25519.sign(message, privkey)
```

### 3. NATS 消息签名

除了 HTTP API 签名，所有通过 NATS 发送的聊天消息也需要签名：

```
1. 构造消息签名内容: ID|Channel|Nickname|Content|Timestamp
2. 使用 privkey 签名
3. 消息包含:
   {
     "id": "...",
     "channel": "...",
     "nickname": "...",
     "content": "...",
     "timestamp": "...",
     "pubkey": "...",     // 发送者公钥
     "signature": "..."   // 消息签名
   }
4. NATS Consumer 验证:
   - 解析消息
   - 使用 pubkey 验证 signature
   - 只持久化验证通过的消息
```

**NATS消息签名算法**:
```
message = ID|Channel|Nickname|Content|Timestamp
signature = ed25519.sign(message, privkey)
```

## 数据库结构

### chat_users 集合

```go
{
  "id": "自动生成",
  "nickname": "用户昵称 (唯一)",
  "pubkey": "Ed25519公钥 (hex编码, 唯一)",
  "is_admin": false,  // 管理员标记
  "created": "创建时间",
  "updated": "更新时间"
}
```

### 索引

- `idx_chat_users_pubkey` - 公钥唯一索引
- `idx_chat_users_nickname` - 昵称唯一索引

## 权限控制

### 普通用户

- ✅ 发送消息
- ✅ 编辑/删除自己的消息
- ✅ 查看频道列表
- ✅ 查看消息历史
- ❌ 创建频道
- ❌ 编辑频道
- ❌ 删除频道
- ❌ 编辑/删除他人消息

### 管理员用户

管理员需要在数据库中手动设置 `is_admin = true`

- ✅ 所有普通用户权限
- ✅ 创建频道
- ✅ 编辑频道
- ✅ 删除频道
- ✅ 编辑/删除任何用户的消息

### 设置管理员

```sql
-- 方法1: 通过 PocketBase Admin UI
访问: http://localhost:8090/_/
找到 chat_users 集合，编辑用户，设置 is_admin = true

-- 方法2: 直接 SQL (需要重启应用)
UPDATE chat_users SET is_admin = 1 WHERE nickname = 'admin_nickname';
```

## API 端点

### 认证相关

- `POST /api/auth/register` - 注册新用户 (无需认证)
  ```json
  Request: { "nickname": "username" }
  Response: {
    "user_id": "...",
    "nickname": "...",
    "public_key": "...",
    "private_key": "..."  // ⚠️ 只返回一次，必须保存
  }
  ```

- `GET /api/auth/me` - 获取当前用户信息 (需要签名)
- `PATCH /api/auth/nickname` - 更新昵称 (需要签名)

### 频道管理

- `GET /api/channels` - 获取频道列表 (无需认证)
- `POST /api/channels` - 创建频道 (需要签名 + 管理员)
- `PATCH /api/channels/{id}` - 更新频道 (需要签名 + 管理员)
- `DELETE /api/channels/{id}` - 停用频道 (需要签名 + 管理员)
- `DELETE /api/channels/{id}/permanent` - 永久删除频道 (需要签名 + 管理员)

### 消息操作

- `POST /api/messages` - 发送消息 (需要签名)
  ```json
  {
    "channel": "channel_id",
    "content": "message text",
    "message_id": "uuid",
    "timestamp": 1234567890,
    "message_pubkey": "...",
    "message_signature": "..."
  }
  ```

- `PATCH /api/messages/{id}` - 编辑消息 (需要签名，只能编辑自己的)
- `DELETE /api/messages/{id}` - 删除消息 (需要签名，只能删除自己的)

## 安全特性

### 1. 防重放攻击

- 所有签名请求包含时间戳
- 服务器验证时间戳在 ±5 分钟内
- 超时请求被拒绝

### 2. 双重签名验证

- **HTTP层**: 请求签名验证身份
- **NATS层**: 消息签名验证真实性

### 3. 密钥对所有权

- 私钥只在用户浏览器存储
- 服务器只保存公钥
- 无法伪造其他用户的签名

### 4. 消息不可篡改

- 每条NATS消息都包含签名
- Consumer验证签名后才持久化
- 无效签名的消息被丢弃

## 前端实现

### 关键文件

- `frontend/src/lib/crypto.ts` - Ed25519 加密工具
- `frontend/src/lib/api.ts` - HTTP 请求签名
- `frontend/src/lib/message.ts` - NATS 消息签名
- `frontend/src/context/CryptoAuthContext.tsx` - 认证上下文
- `frontend/src/pages/Register.tsx` - 注册页面

### 使用示例

```typescript
// 1. 注册
import { register } from '@/lib/api';
import { saveKeys } from '@/lib/crypto';

const response = await register('my_nickname');
saveKeys(
  response.public_key,
  response.private_key,
  response.nickname,
  response.user_id
);

// 2. 发送签名的HTTP请求
import { apiRequest } from '@/lib/api';

const data = await apiRequest({
  method: 'POST',
  path: '/channels',
  body: { name: 'new-channel' },
  requiresAuth: true,  // 自动添加签名
});

// 3. 发送签名的NATS消息
import { signChatMessage } from '@/lib/message';
import { sendMessage } from '@/lib/api';

const signedMsg = await signChatMessage(channel, nickname, content);
await sendMessage(
  signedMsg.channel,
  signedMsg.content,
  signedMsg.message_id,
  signedMsg.timestamp,
  signedMsg.message_pubkey,
  signedMsg.message_signature
);
```

## 后端实现

### 关键文件

- `internal/auth/middleware.go` - HTTP 签名验证中间件
- `internal/auth/register.go` - 用户注册逻辑
- `internal/nats/verify.go` - NATS 消息签名验证
- `internal/nats/consumer.go` - 消息消费和验证
- `internal/bootstrap/schema.go` - 数据库表定义

### 中间件使用

```go
// 需要认证的路由
se.Router.POST("/api/messages", func(e *core.RequestEvent) error {
    if err := auth.VerifySignature(e.App)(e); err != nil {
        return err
    }
    
    nickname := auth.GetAuthNickname(e)
    pubkey := auth.GetAuthPubkey(e)
    isAdmin := auth.IsAdmin(e)
    
    // ... 处理请求
})

// 需要管理员权限的路由
se.Router.POST("/api/channels", func(e *core.RequestEvent) error {
    if err := auth.VerifySignature(e.App)(e); err != nil {
        return err
    }
    if err := auth.RequireAdmin()(e); err != nil {
        return err
    }
    
    // ... 处理请求
})
```

## 注意事项

⚠️ **重要安全提示**:

1. **私钥安全**: 私钥存储在浏览器 localStorage 中。清除浏览器数据会丢失私钥，无法恢复账号。
2. **多设备**: 每个设备/浏览器需要单独注册，无法共享账号。
3. **备份**: 用户应该导出/备份私钥以防丢失。
4. **管理员权限**: 必须手动在数据库中设置，不能通过 API 设置。
5. **NATS安全**: 确保NATS服务器配置了适当的ACL规则。

## 迁移指南

如果从旧版本迁移:

1. 旧的 `users` 集合 (PocketBase默认) 继续用于管理后台登录
2. 新的 `chat_users` 集合用于聊天用户
3. 所有现有用户需要重新注册获取新的密钥对
4. 旧消息保持不变，但新消息需要签名

## 测试

### 测试注册

```bash
curl -X POST http://localhost:8090/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"nickname": "testuser"}'
```

### 测试签名请求

需要使用前端或编写签名脚本，因为需要 Ed25519 签名。

## 故障排除

### "Missing authentication headers"

- 确保请求包含 `X-Pubkey`, `X-Signature`, `X-Timestamp` 头
- 检查前端是否正确保存了密钥

### "Signature verification failed"

- 检查消息构造格式是否正确
- 确保时间戳格式正确 (Unix timestamp)
- 验证公钥/私钥是否匹配

### "Timestamp expired"

- 检查客户端时间是否正确
- 确保时间戳在 ±5 分钟内

### "NATS Consumer: Message signature verification failed"

- 检查NATS消息是否包含 `pubkey` 和 `signature` 字段
- 验证消息签名格式: `ID|Channel|Nickname|Content|Timestamp`
- 确保时间戳为Unix秒数

## 未来改进

- [ ] 支持密钥导出/导入功能
- [ ] 支持密钥轮换
- [ ] 添加多设备支持 (密钥同步)
- [ ] 实现会话管理
- [ ] 添加速率限制
- [ ] 支持消息加密 (端到端)

