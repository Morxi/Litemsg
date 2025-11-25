# NATS KV 用户Session和临时Channel管理系统

本文档描述了LiteMsg中新增的NATS KV管理功能，用于管理用户Session和临时Channel。

## 功能概述

### 1. NATS KV存储结构

系统使用3个NATS KV存储桶：

- **USER_SESSIONS**: 存储用户Session信息
- **TEMP_CHANNELS**: 存储临时Channel信息
- **USER_CHANNEL_MAP**: 存储用户与Channel的映射关系

### 2. 核心组件

#### KVManager (`internal/nats/kv_manager.go`)
- 管理NATS KV存储桶的创建和操作
- 提供Session和Channel的CRUD操作
- 自动清理过期数据
- 提供存储状态监控

#### TempChannelManager (`internal/nats/temp_channel_manager.go`)
- 管理用户的临时NATS Channel
- 为每个用户创建独立的临时Channel
- 支持消息发布和订阅
- 自动清理过期的临时Channel

#### 增强的SessionManager (`internal/session/manager.go`)
- 集成NATS KV存储以提升性能
- 支持多层缓存（内存 -> KV -> 数据库）
- 增强的Session清理机制

## API接口

### Session管理

#### 获取用户Session列表
```bash
GET /api/nats-kv/sessions
Headers: X-Pubkey, X-Signature, X-Timestamp
```

#### 刷新Session
```bash
POST /api/nats-kv/sessions/{sessionId}/refresh
Headers: X-Pubkey, X-Signature, X-Timestamp
```

#### 删除Session
```bash
DELETE /api/nats-kv/sessions/{sessionId}
Headers: X-Pubkey, X-Signature, X-Timestamp
```

### 临时Channel管理

#### 获取用户的临时Channel列表
```bash
GET /api/nats-kv/temp-channels
Headers: X-Pubkey, X-Signature, X-Timestamp
```

#### 创建临时Channel
```bash
POST /api/nats-kv/temp-channels
Headers: X-Pubkey, X-Signature, X-Timestamp
Content-Type: application/json

{
  "name": "my-temp-channel",
  "description": "A temporary channel for testing"
}
```

#### 发送消息到临时Channel
```bash
POST /api/nats-kv/temp-channels/{channelId}/messages
Headers: X-Pubkey, X-Signature, X-Timestamp
Content-Type: application/json

{
  "content": "Hello, temporary channel!",
  "type": "text"
}
```

#### 删除临时Channel
```bash
DELETE /api/nats-kv/temp-channels/{channelId}
Headers: X-Pubkey, X-Signature, X-Timestamp
```

### 系统管理

#### 获取KV系统状态
```bash
GET /api/nats-kv/status
```

#### 清理过期数据
```bash
POST /api/nats-kv/cleanup
Headers: X-Pubkey, X-Signature, X-Timestamp
```

## 配置说明

### 默认配置

- **Session默认过期时间**: 24小时
- **临时Channel默认过期时间**: 24小时
- **临时Channel默认消息限制**: 1000条
- **每个用户最大Session数**: 5个
- **每个用户最大临时Channel数**: 3个

### 自动清理机制

系统会在以下时机自动清理过期数据：
- 启动后30分钟执行初始清理
- 每6小时执行定期清理
- Session Manager每小时清理内存缓存
- KV Manager支持按需清理

## 使用示例

### 1. 启动NATS服务器

```bash
# 使用Docker启动NATS
docker run -d --name nats -p 4222:4222 -p 8222:8222 nats:latest

# 或者使用WebSocket端口（用于前端连接）
docker run -d --name nats -p 4222:4222 -p 8222:8222 nats:latest --ws_port 8222
```

### 2. 启动LiteMsg应用

```bash
go run cmd/main.go serve
```

### 3. 测试API接口

```bash
# 检查系统状态
curl http://localhost:8090/api/nats-kv/status

# 创建临时Channel（需要签名）
curl -X POST http://localhost:8090/api/nats-kv/temp-channels \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{"name": "test-channel", "description": "Test channel"}'
```

### 4. 运行测试脚本

```bash
# 确保NATS服务器运行后
go run test_nats_kv.go
```

## 数据结构

### Session数据结构
```json
{
  "session_id": "session_123",
  "user_id": "user_456",
  "pubkey": "pubkey_hex",
  "nats_channel": "saved.user_456.session_123",
  "is_active": true,
  "created_at": "2024-01-01T00:00:00Z",
  "expires_at": "2024-01-02T00:00:00Z",
  "last_active": "2024-01-01T12:00:00Z",
  "user_agent": "Mozilla/5.0...",
  "ip_address": "192.168.1.1"
}
```

### 临时Channel数据结构
```json
{
  "id": "temp_abc123",
  "owner_id": "user_456",
  "name": "my-channel",
  "description": "My temporary channel",
  "subject": "temp.user_456.temp_abc123",
  "stream_name": "TEMP_temp_abc123",
  "is_active": true,
  "created_at": "2024-01-01T00:00:00Z",
  "expires_at": "2024-01-02T00:00:00Z",
  "config": {
    "max_age": "24h",
    "max_messages": 1000,
    "storage": "file"
  }
}
```

## 性能优化

### 1. 多层缓存
- **内存缓存**: 最快访问，用于活跃Session
- **KV存储**: 中等速度，持久化存储
- **数据库**: 慢速，作为最终备份

### 2. 批量操作
- KV Manager支持批量清理操作
- 减少网络往返次数

### 3. 连接池
- NATS连接复用
- JetStream上下文缓存

## 故障排除

### 常见问题

1. **NATS连接失败**
   - 确保NATS服务器正在运行
   - 检查网络连接和端口配置

2. **KV存储初始化失败**
   - 确保NATS JetStream已启用
   - 检查存储空间权限

3. **Session过期未清理**
   - 检查清理定时任务是否正常运行
   - 手动调用清理API接口

### 调试命令

```bash
# 查看NATS服务器状态
curl http://localhost:8222/jsz?acc=all&streams=true

# 查看KV存储状态
curl http://localhost:8222/jsz?acc=all&kv=true

# 检查应用日志
tail -f pb_data/logs/app.log
```

## 安全考虑

1. **认证**: 所有API需要Ed25519签名验证
2. **授权**: 用户只能访问自己的Session和Channel
3. **数据隔离**: 每个用户的数据完全隔离
4. **过期机制**: 自动清理过期数据防止数据泄露

## 扩展性

该NATS KV系统设计为可扩展的：

- **水平扩展**: 支持NATS集群模式
- **存储扩展**: 支持多种存储后端（文件/内存）
- **功能扩展**: 可添加更多KV存储桶用于其他功能

## 相关文件

- `internal/nats/kv_manager.go` - KV存储管理器
- `internal/nats/temp_channel_manager.go` - 临时Channel管理器
- `internal/session/manager.go` - 增强的Session管理器
- `internal/api/routes/nats_kv.go` - API路由定义
- `internal/bootstrap/nats_kv.go` - 系统初始化脚本
- `test_nats_kv.go` - 功能测试脚本