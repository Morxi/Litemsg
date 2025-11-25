# 频道管理功能

## 概述

LiteMsg现在支持完整的频道（Channel）管理功能，并且每个频道可以独立配置消息是否持久化到PocketBase数据库。

## 功能特性

### 1. 数据库驱动的频道管理
- 所有频道信息存储在PocketBase的`channels`集合中
- 支持动态创建、更新、删除频道
- 频道列表实时同步到NATS Manager

### 2. 消息持久化配置
- **`persist_messages`** 字段控制是否持久化该频道的消息
- `persist_messages = true`: 消息会被Consumer持久化到`channel_messages`表
- `persist_messages = false`: 消息只保存在NATS JetStream中，不写入数据库

### 3. 频道统计
- 自动统计每个频道的消息数量
- 追踪频道的活跃状态

## 数据库结构

### channels 集合

| 字段 | 类型 | 说明 | 默认值 |
|------|------|------|--------|
| name | Text | 频道名称（唯一） | 必填 |
| description | Text | 频道描述 | 可选 |
| persist_messages | Bool | 是否持久化消息 | true |
| active | Bool | 频道是否激活 | true |
| message_count | Number | 消息总数 | 0 |
| max_age_days | Number | 消息保留天数 | 30 |
| created | Date | 创建时间 | 自动 |
| updated | Date | 更新时间 | 自动 |

索引：
- `idx_channels_name`: 频道名称唯一索引

## API 端点

### 1. 获取频道列表
```http
GET /api/channels
```

**返回示例：**
```json
[
  {
    "id": "abc123",
    "name": "general",
    "description": "General discussion",
    "persist_messages": true,
    "message_count": 150,
    "max_age_days": 30,
    "created": "2024-01-01T00:00:00Z"
  },
  {
    "id": "def456",
    "name": "temp",
    "description": "Temporary chat (no persistence)",
    "persist_messages": false,
    "message_count": 45,
    "max_age_days": 7,
    "created": "2024-01-02T00:00:00Z"
  }
]
```

### 2. 创建新频道
```http
POST /api/channels
Content-Type: application/json
X-Pubkey: YOUR_PUBKEY
X-Signature: YOUR_SIGNATURE
X-Timestamp: TIMESTAMP

{
  "name": "dev-team",
  "description": "Development team chat",
  "persist_messages": true,
  "max_age_days": 30
}
```

**参数说明：**
- `name` (必填): 频道名称，必须唯一
- `description` (可选): 频道描述
- `persist_messages` (可选): 是否持久化消息，默认为`true`
- `max_age_days` (可选): 消息保留天数，默认为30

**返回示例：**
```json
{
  "id": "xyz789",
  "name": "dev-team",
  "description": "Development team chat",
  "persist_messages": true,
  "max_age_days": 30,
  "message_count": 0,
  "created": "2024-01-03T00:00:00Z"
}
```

### 3. 更新频道
```http
PATCH /api/channels/{id}
{
  "description": "Updated description",
  "persist_messages": false,
  "max_age_days": 15
}
```

**可更新字段：**
- `description`: 频道描述
- `persist_messages`: 持久化配置
- `max_age_days`: 消息保留天数
- `active`: 激活状态

**返回示例：**
```json
{
  "id": "xyz789",
  "name": "dev-team",
  "description": "Updated description",
  "persist_messages": false,
  "max_age_days": 15,
  "active": true,
  "message_count": 25
}
```

### 4. 删除（停用）频道
```http
DELETE /api/channels/{id}
Content-Type: application/json
X-Pubkey: YOUR_PUBKEY
X-Signature: YOUR_SIGNATURE
X-Timestamp: TIMESTAMP
```

**说明：** 这是软删除，只会将频道标记为inactive，不会删除数据。

**返回示例：**
```json
{
  "status": "deactivated"
}
```

## 使用示例

### 示例 1：创建持久化频道
```bash
# 创建一个消息会持久化的频道
curl -X POST http://localhost:8090/api/channels \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{
    "name": "important-chat",
    "description": "Important conversations",
    "persist_messages": true,
    "max_age_days": 30
  }'
```

此频道的所有消息都会：
1. 保存到NATS JetStream（用于实时分发）
2. 持久化到PocketBase数据库（永久存储）
3. 可通过`/api/channel-messages`查询历史消息

### 示例 2：创建临时频道（不持久化）
```bash
# 创建一个消息不持久化的临时频道
curl -X POST http://localhost:8090/api/channels \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{
    "name": "temp-chat",
    "description": "Temporary chat channel",
    "persist_messages": false,
    "max_age_days": 7
  }'
```

此频道的消息只会：
1. 保存到NATS JetStream（受JetStream配置限制，如7天）
2. **不会**写入PocketBase数据库
3. 节省数据库存储空间

### 示例 3：切换频道持久化模式
```bash
# 将频道从持久化改为不持久化
curl -X PATCH http://localhost:8090/api/channels/xyz789 \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{
    "persist_messages": false
  }'
```

**注意：** 配置更改只影响新消息，已持久化的消息不会被删除。

### 示例 4：发送消息到不同频道
```bash
# 发送到持久化频道
curl -X POST http://localhost:8090/api/channel-messages \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{
    "channel_id": "important-chat",
    "content": "This will be saved to database",
    "type": "text"
  }'

# 发送到临时房间
curl -X POST http://localhost:8090/api/messages \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "temp-chat",
    "nickname": "Bob",
    "content": "This will only be in JetStream"
  }'
```

## 工作流程

### 消息发布与持久化流程

```
用户发送消息
      ↓
  API接收
      ↓
发布到NATS (chat.{channel})
      ↓
JetStream存储 (CHAT_MESSAGES stream)
      ↓
Durable Consumer接收
      ↓
查询房间配置 (channels表)
      ↓
├─→ persist_messages = true
│     ↓
│   写入chat_messages表
│     ↓
│   更新message_count
│
└─→ persist_messages = false
      ↓
    跳过数据库写入
      ↓
    只更新message_count
```

### 房间创建流程

```
POST /api/channels
      ↓
验证房间名称唯一性
      ↓
创建channels记录
      ↓
调用 natsManager.ReloadChannels()
      ↓
从数据库重新加载房间列表
      ↓
返回新房间信息
```

## 默认房间

系统启动时会自动创建以下默认房间：

| 房间名 | 描述 | 持久化 |
|--------|------|--------|
| general | General discussion | ✅ Yes |
| random | Random chat | ✅ Yes |
| announcements | Important announcements | ✅ Yes |
| temp | Temporary chat (no persistence) | ❌ No |

## 最佳实践

### 1. 选择持久化策略

**应该持久化的房间：**
- 重要的业务讨论
- 需要审计追踪的对话
- 客户支持聊天
- 项目协作讨论

**不应该持久化的房间：**
- 临时讨论组
- 测试/开发环境
- 高频率通知频道
- 对话记录不重要的场景

### 2. 性能考虑

- 不持久化的房间性能更高（无数据库写入开销）
- 适合高并发、低价值的消息场景
- 节省数据库存储和I/O

### 3. 数据管理

```bash
# 查看所有房间及其配置
curl http://localhost:8090/api/channels | jq '.[] | {name, persist_messages, message_count}'

# 查看持久化统计
curl http://localhost:8090/api/messages/archive/stats

# 查询特定房间的持久化消息
curl "http://localhost:8090/api/messages/persisted?channel=general&limit=100"
```

## 监控和日志

### Consumer日志示例

```log
# 持久化消息
[Consumer] Persisted message abc-123 (seq: 1, channel: general, user: Alice)

# 跳过持久化
[Consumer] Message from channel 'temp' not persisted (persistence disabled)

# 更新统计
[Consumer] Updated message count for channel general: 151
```

### 房间加载日志

```log
[NATS Manager] Loaded 4 channels from database
```

## 故障排查

### 问题：消息没有被持久化

**检查步骤：**
1. 确认房间存在且active=true
```bash
curl http://localhost:8090/api/channels | jq '.[] | select(.name=="your-channel")'
```

2. 检查persist_messages配置
```bash
curl http://localhost:8090/api/channels | jq '.[] | select(.name=="your-channel") | .persist_messages'
```

3. 查看Consumer日志
```bash
# 应该看到类似的日志
[Consumer] Persisted message ... (channel: your-channel)
# 或者
[Consumer] Message from channel 'your-channel' not persisted (persistence disabled)
```

### 问题：房间列表没有更新

**解决方案：**
- 房间的创建/更新/删除会自动触发`natsManager.ReloadChannels()`
- 如果仍然有问题，重启应用会强制重新加载

### 问题：旧房间消息丢失

**说明：**
- 如果将房间的`persist_messages`从true改为false，已持久化的消息不会被删除
- 可以通过`/api/messages/persisted`继续访问旧消息
- 只是新消息不再持久化

## 与前端集成

### React示例

```typescript
// 获取房间列表
const fetchChannels = async () => {
  const response = await fetch('/api/channels');
  const channels = await response.json();
  return channels;
};

// 创建新房间
const createChannel = async (name: string, description: string, persist: boolean) => {
  const response = await fetch('/api/channels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      description,
      persist_messages: persist
    })
  });
  return response.json();
};

// 更新房间持久化配置
const updateChannelPersistence = async (channelId: string, persist: boolean) => {
  const response = await fetch(`/api/channels/${channelId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      persist_messages: persist
    })
  });
  return response.json();
};

// 组件示例
function ChannelList() {
  const [channels, setChannels] = useState([]);

  useEffect(() => {
    fetchChannels().then(setChannels);
  }, []);

  return (
    <div>
      {channels.map(channel => (
        <div key={channel.id}>
          <h3>{channel.name}</h3>
          <p>{channel.description}</p>
          <span>
            {channel.persist_messages ? '💾 Persistent' : '⚡ Temporary'}
          </span>
          <span>Messages: {channel.message_count}</span>
        </div>
      ))}
    </div>
  );
}
```

## 数据迁移

如果你有旧版本的NiteChat，房间是硬编码的，现在需要迁移到数据库：

```bash
# 系统会在首次启动时自动创建默认房间
# 如果你有自定义房间，需要通过API创建：

curl -X POST http://localhost:8090/api/channels \
  -H "Content-Type: application/json" \
  -d '{"name": "your-old-channel", "description": "Migrated channel", "persist_messages": true}'
```

## 总结

房间管理系统的核心优势：

✅ **灵活性**: 每个房间独立配置持久化策略
✅ **性能**: 临时房间不写数据库，提升性能
✅ **可管理**: 通过API和数据库完整管理房间
✅ **统计**: 自动追踪消息数量和房间活跃度
✅ **兼容性**: JetStream仍然保存所有消息用于实时分发
✅ **灵活切换**: 可以随时更改房间的持久化配置

这个系统让你可以根据实际需求，为不同类型的聊天场景选择最合适的存储策略。

