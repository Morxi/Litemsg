# 快速开始 - 新认证系统

## 启动应用

```bash
# 启动后端 (包含 NATS)
go run cmd/main.go serve

# 或使用已编译的可执行文件
./main serve
```

应用将在 `http://localhost:8090` 启动

## 首次使用

### 1. 注册账号

1. 访问 `http://localhost:8090`
2. 系统会自动跳转到注册页面 `/register`
3. 输入一个昵称 (例如: `alice`)
4. 点击 "Create Account"
5. **重要**: 你的加密密钥已自动生成并保存在浏览器中

```
┌─────────────────────────────────┐
│   Create Account                │
│                                 │
│   Nickname: alice               │
│                                 │
│   🔐 Anonymous & Secure         │
│   Your encryption keys will be  │
│   stored locally in your        │
│   browser. Keep them safe!      │
│                                 │
│   [Create Account]              │
└─────────────────────────────────┘
```

### 2. 开始聊天

注册成功后，你将进入聊天界面：

- 左侧: 频道列表
- 中间: 聊天消息区
- 右上角: 显示你的昵称和登出按钮

选择一个频道 (如 `general`)，开始发送消息！

### 3. 设置管理员

普通用户只能发送消息，不能创建频道。要成为管理员：

#### 方法1: 使用 PocketBase Admin UI

1. 访问 `http://localhost:8090/_/`
2. 登录 (默认账号见下文)
3. 找到 `chat_users` 集合
4. 找到你的用户 (例如 `alice`)
5. 编辑记录，将 `is_admin` 设置为 `true`
6. 保存
7. 刷新聊天页面

**默认管理员账号**:
- Email: `admin@example.com`
- Password: `password`

#### 方法2: 直接修改数据库

```bash
# 进入数据库目录
cd pb_data

# 使用 sqlite3 修改
sqlite3 data.db

# 执行 SQL
UPDATE chat_users SET is_admin = 1 WHERE nickname = 'alice';

# 退出
.exit
```

### 4. 创建频道 (管理员)

成为管理员后，你可以创建频道：

1. 点击频道列表顶部的 `+` 按钮
2. 输入频道信息:
   - Name: `tech-talk`
   - Description: `Technical discussions`
   - Persist messages: ✓ (勾选以持久化消息)
3. 点击 "Create Channel"

## 多用户测试

### 测试场景: Alice 和 Bob

1. **Alice 注册并成为管理员**:
   ```
   浏览器1: http://localhost:8090/register
   昵称: alice
   → 在 Admin UI 中设置 is_admin = true
   ```

2. **Bob 注册 (普通用户)**:
   ```
   浏览器2 (隐身模式): http://localhost:8090/register
   昵称: bob
   ```

3. **Alice 创建频道**:
   ```
   浏览器1: 点击 + 创建频道 "team-chat"
   ```

4. **双方聊天**:
   ```
   浏览器1 (Alice): 在 #team-chat 发送 "Hello team!"
   浏览器2 (Bob): 看到 Alice 的消息，回复 "Hi Alice!"
   ```

5. **测试权限**:
   ```
   浏览器2 (Bob): 尝试点击 + 创建频道
   → 应该失败并显示错误: "Admin access required"
   ```

## 验证签名系统

### 查看控制台日志

启动服务器后，发送消息时会看到签名验证日志：

```
[Auth] Request authenticated for user: alice (admin: true)
[NATS Manager] Publishing message to channel: general
[Consumer] Message signature verified successfully (ID: abc-123, Nickname: alice, Pubkey: 1a2b3c4d5e6f7890...)
[Consumer] Message persisted to DB: abc-123
```

### 测试签名失败

如果你尝试伪造消息 (例如修改 nickname 但不重新签名)，会看到：

```
[Consumer] Message signature verification failed: signature verification failed (ID: xyz-789, Nickname: fake)
```

这条消息会被丢弃，不会保存到数据库。

## 功能清单

### 普通用户 ✅

- [x] 注册账号 (只需昵称)
- [x] 查看频道列表
- [x] 发送消息 (带签名)
- [x] 查看消息历史
- [x] 编辑自己的消息
- [x] 删除自己的消息
- [x] 上传附件
- [x] 实时消息 (通过 NATS)

### 管理员 ✅

- [x] 所有普通用户功能
- [x] 创建频道
- [x] 编辑频道设置
- [x] 删除/停用频道
- [x] 编辑任何用户的消息
- [x] 删除任何用户的消息

### 安全特性 ✅

- [x] Ed25519 数字签名认证
- [x] HTTP 请求签名验证
- [x] NATS 消息签名验证
- [x] 防重放攻击 (时间戳验证)
- [x] 公钥绑定 (无法伪造身份)
- [x] 消息完整性验证

## API 测试

### 注册新用户

```bash
curl -X POST http://localhost:8090/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "nickname": "charlie"
  }'
```

响应:
```json
{
  "user_id": "xyz789...",
  "nickname": "charlie",
  "public_key": "1a2b3c4d...",
  "private_key": "9f8e7d6c..."
}
```

⚠️ **注意**: `private_key` 只返回一次，必须保存！

### 获取频道列表 (无需认证)

```bash
curl http://localhost:8090/api/channels
```

### 发送消息 (需要签名)

这个需要在前端完成，因为需要使用私钥签名。

或者使用 Go 脚本:

```go
// TODO: 提供示例签名脚本
```

## 故障排除

### 问题: 注册后无法发送消息

**症状**: 点击发送按钮没有反应

**解决**:
1. 打开浏览器控制台 (F12)
2. 检查是否有错误
3. 确认 `localStorage` 中有以下键:
   - `chat_private_key`
   - `chat_public_key`
   - `chat_nickname`
   - `chat_user_id`

### 问题: "Admin access required" 错误

**症状**: 无法创建频道

**解决**:
1. 确认你已在数据库中设置 `is_admin = true`
2. 刷新页面使认证状态更新
3. 检查控制台日志确认 `admin: true`

### 问题: 清除浏览器数据后无法登录

**症状**: 注册过的昵称显示"已被占用"

**解决**:
- 私钥丢失后无法恢复该账号
- 使用不同的昵称注册新账号
- 或者在数据库中删除旧账号记录

```sql
DELETE FROM chat_users WHERE nickname = 'old_nickname';
```

### 问题: NATS 消息签名验证失败

**症状**: 消息发送但未保存

**解决**:
1. 检查浏览器控制台是否有签名错误
2. 确认前端和后端的签名格式一致:
   ```
   ID|Channel|Nickname|Content|Timestamp
   ```
3. 验证时间戳格式正确 (Unix秒数，不是毫秒)
4. 查看服务器日志获取详细错误

## 下一步

- 📖 阅读 [AUTH_SYSTEM.md](./AUTH_SYSTEM.md) 了解详细架构
- 🔐 备份你的私钥 (计划中的功能)
- 🎨 自定义主题 (右上角设置)
- 🤖 创建 Bot (频道右键菜单)

## 技术栈

- **后端**: Go + PocketBase + NATS
- **前端**: React + TypeScript + Vite
- **加密**: Ed25519 (golang.org/x/crypto + @noble/ed25519)
- **数据库**: SQLite (通过 PocketBase)
- **消息队列**: NATS JetStream

## 获取帮助

- 查看日志: 服务器控制台 + 浏览器控制台 (F12)
- 检查 NATS: `http://localhost:8222` (NATS监控端口)
- PocketBase Admin: `http://localhost:8090/_/`

祝使用愉快！🚀

