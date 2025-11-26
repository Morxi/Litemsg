# 管理员标识显示修复

## 问题描述
消息列表中没有显示管理员的金色皇冠图标（👑）。特别是：
- ✅ 发送消息时可以看到管理员图标
- ❌ 刷新页面后，历史消息中的管理员图标消失

## 根本原因
1. **数据库字段缺失**：`chat_messages` 表缺少 `pubkey` 和 `signature` 字段
2. **保存时未包含**：保存消息到数据库时没有存储 pubkey 和 signature
3. **读取时未返回**：从数据库获取消息时没有返回 pubkey 字段
4. **前端类型定义缺失**：`Message` 接口没有定义 `pubkey` 和 `signature` 字段

## 解决方案

### 1. 数据库Schema更新
**文件：** `internal/bootstrap/schema.go`

添加字段到 `chat_messages` 表：
```go
&core.TextField{Name: "pubkey"},    // Message signer's public key
&core.TextField{Name: "signature"}, // Message signature
```

**迁移逻辑：**
```go
// 为现有数据库自动添加这些字段
if messageCollection.Fields.GetByName("pubkey") == nil {
    messageCollection.Fields.Add(&core.TextField{Name: "pubkey"})
    needsUpdate = true
}
if messageCollection.Fields.GetByName("signature") == nil {
    messageCollection.Fields.Add(&core.TextField{Name: "signature"})
    needsUpdate = true
}
```

### 2. 保存消息时包含字段
**文件：** `internal/nats/consumer.go`

```go
record.Set("pubkey", msg.Pubkey)
record.Set("signature", msg.Signature)
```

### 3. 读取消息时返回字段
**文件：** `internal/api/routes.go`

**函数：** `fetchPersistedMessages()`
```go
messages = append(messages, nats.Message{
    ID:        record.GetString("message_id"),
    Channel:   record.GetString("channel"),
    Nickname:  record.GetString("nickname"),
    Content:   record.GetString("content"),
    Timestamp: timestamp.Time(),
    Pubkey:    record.GetString("pubkey"),    // ✅ 添加
    Signature: record.GetString("signature"), // ✅ 添加
})
```

**函数：** 编辑消息响应
```go
return e.JSON(http.StatusOK, map[string]interface{}{
    // ... 其他字段
    "pubkey":    record.GetString("pubkey"),    // ✅ 添加
    "signature": record.GetString("signature"), // ✅ 添加
    "edited":    record.GetBool("edited"),
    "edited_at": record.GetDateTime("edited_at").Time(),
})
```

### 4. 前端类型定义更新
**文件：** `frontend/src/hooks/useWebSocketClient.ts`

**更新 Message 接口：**
```typescript
export interface Message {
    id: string;
    channel: string;
    nickname: string;
    content: string;
    timestamp: string;
    type?: string; // "message", "update", "delete"
    edited?: boolean;
    pubkey?: string;    // ✅ 添加 - Ed25519 public key
    signature?: string; // ✅ 添加 - Ed25519 signature
}
```

**文件：** `frontend/src/pages/Dashboard.tsx`

**简化类型使用：**
```typescript
// 之前（需要类型断言）
const msgPubkey = (message as Message & { pubkey?: string }).pubkey;

// 修复后（直接访问）
const msgPubkey = message.pubkey;
```

## 数据流

### 完整流程（修复后）

```
用户发送消息
    ↓
前端签名消息（包含 pubkey + signature）
    ↓
后端验证签名
    ↓
消息发布到 NATS
    ↓
Consumer 消费消息
    ↓
保存到数据库（包含 pubkey + signature）    ✅ 修复点1
    ↓
前端请求历史消息
    ↓
从数据库读取消息（返回 pubkey + signature） ✅ 修复点2
    ↓
前端收到消息（带 pubkey）
    ↓
异步获取用户元数据（通过 pubkey）         ✅ 修复点3
    ↓
获取 is_admin 状态
    ↓
显示管理员皇冠图标 👑                      ✅ 最终结果
```

## 影响范围

### 修改的文件
1. ✅ `internal/bootstrap/schema.go` - 数据库Schema（添加字段）
2. ✅ `internal/nats/consumer.go` - 消息持久化（保存 pubkey）
3. ✅ `internal/api/routes.go` - API响应（返回 pubkey）
4. ✅ `frontend/src/hooks/useWebSocketClient.ts` - 前端类型定义
5. ✅ `frontend/src/pages/Dashboard.tsx` - 移除类型断言

### 不受影响
- ✅ 用户元数据缓存系统（已经正确实现）
- ✅ NATS消息格式（已经包含 pubkey）
- ✅ 非持久化消息（直接从 NATS Stream 读取，已包含 pubkey）

## 为什么非持久化频道工作正常？

非持久化频道的消息**不保存到数据库**，而是直接从 **NATS Stream** 中读取。NATS Stream 中的消息一直都包含 `pubkey` 字段，所以：

- ✅ 发送新消息：通过 NATS 推送，包含 pubkey → 显示管理员图标
- ✅ 刷新页面：从 NATS Stream 加载历史，包含 pubkey → 显示管理员图标

持久化频道的问题在于：
- ✅ 发送新消息：通过 NATS 推送，包含 pubkey → 显示管理员图标
- ❌ 刷新页面：从**数据库**加载历史，**缺少 pubkey** → 管理员图标消失

### 数据流对比

```
非持久化频道（正常）:
发送消息 → NATS Stream (pubkey ✓) → 前端显示 (✓)
刷新页面 → NATS Stream (pubkey ✓) → 前端显示 (✓)

持久化频道（修复前）:
发送消息 → NATS Stream (pubkey ✓) → 前端显示 (✓)
         ↓
       保存到数据库 (pubkey ✗) 
         ↓
刷新页面 → 数据库 (pubkey ✗) → 前端显示 (✗)

持久化频道（修复后）:
发送消息 → NATS Stream (pubkey ✓) → 前端显示 (✓)
         ↓
       保存到数据库 (pubkey ✓) 
         ↓
刷新页面 → 数据库 (pubkey ✓) → 前端显示 (✓)
```

## 测试验证

### 测试步骤

1. **重启应用**
   ```bash
   # 停止应用
   # 启动应用（会自动运行数据库迁移）
   ```

2. **验证数据库字段**
   - 打开 PocketBase Admin
   - 查看 `chat_messages` 集合
   - 确认有 `pubkey` 和 `signature` 字段

3. **发送测试消息**
   ```
   - 管理员用户发送消息
   - 刷新页面
   - 验证消息旁边显示金色皇冠图标
   ```

4. **检查历史消息**
   ```
   - 切换频道
   - 加载历史消息
   - 验证管理员消息有皇冠图标
   ```

### 预期结果

#### ✅ 正确显示
```
admin_user 👑 🛡️  Hello everyone!
    ↑      ↑   ↑
  昵称   管理员 已验证
```

#### ❌ 错误显示（修复前）
```
admin_user 🛡️  Hello everyone!
    ↑      ↑
  昵称   已验证
（缺少管理员图标）
```

## 兼容性

### 向后兼容
- ✅ 旧消息（没有 pubkey）：正常显示，不显示管理员图标
- ✅ 新消息（有 pubkey）：正确显示管理员图标
- ✅ 游客消息（无 pubkey）：正常显示，无图标

### 数据迁移
- ✅ 自动迁移：应用启动时自动添加新字段
- ✅ 无需手动操作：现有数据保持不变
- ✅ 性能影响：最小（仅添加字段，不修改数据）

## 技术细节

### 数据库字段类型
```go
pubkey    TextField  // Ed25519公钥（64字符hex）
signature TextField  // Ed25519签名（128字符hex）
```

### 索引
- 无需添加索引（查询不使用这些字段过滤）
- pubkey 仅用于前端异步查询用户信息

### 存储空间
- 每条消息额外存储约 200 字节
- 1000 条消息约 200KB
- 对性能影响可忽略不计

## 相关文档
- `USER_METADATA_CACHE.md` - 用户元数据缓存系统
- `SECURITY_ARCHITECTURE.md` - 安全架构
- `AUTH_SYSTEM.md` - 认证系统

## 总结

### 修复内容
1. ✅ 数据库Schema添加字段
2. ✅ 保存消息时存储 pubkey
3. ✅ 读取消息时返回 pubkey
4. ✅ 自动迁移现有数据库

### 效果
- ✅ 管理员消息正确显示皇冠图标
- ✅ 已验证用户正确显示盾牌图标
- ✅ 用户身份一目了然
- ✅ 向后兼容，无破坏性变更

---

**修复完成时间：** 2024-11-19
**版本：** v1.0.1

