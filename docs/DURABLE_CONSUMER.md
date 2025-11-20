# Durable Consumer 持久化消费者

## 概述

本系统实现了一个基于NATS JetStream的Durable Consumer（持久化消费者），用于自动将聊天消息持久化到PocketBase数据库中，并预留了S3/WebDAV归档功能。

## 功能特性

### 1. 消息持久化
- **自动消费**: 从NATS JetStream的`CHAT_MESSAGES`流自动消费消息
- **幂等性**: 通过`message_id`确保消息不会重复存储
- **容错性**: 使用Durable Consumer，即使服务重启也不会丢失消息
- **确认机制**: 只有成功持久化后才会ACK消息

### 2. 数据库结构

#### chat_messages 集合
存储所有聊天消息的主表：

| 字段 | 类型 | 说明 |
|------|------|------|
| message_id | Text | 消息唯一ID |
| channel | Text | 频道名称 |
| nickname | Text | 用户昵称 |
| content | Text | 消息内容 |
| timestamp | Date | 消息时间戳 |
| nats_sequence | Number | NATS序列号 |
| archived | Bool | 是否已归档 |
| archive_location | Text | 归档位置（S3/WebDAV路径） |

索引：
- `idx_chat_messages_channel`: 频道索引
- `idx_chat_messages_timestamp`: 时间戳索引
- `idx_chat_messages_archived`: 归档状态索引
- `idx_chat_messages_message_id`: 消息ID唯一索引

#### archive_config 集合
存储归档配置：

| 字段 | 类型 | 说明 |
|------|------|------|
| name | Text | 配置名称 |
| type | Select | 归档类型：s3/webdav/local |
| enabled | Bool | 是否启用 |
| config | JSON | 连接配置（包含凭证等） |
| archive_after_days | Number | 多少天后归档 |

### 3. 归档系统

#### 支持的归档类型

##### S3配置示例
```json
{
  "endpoint": "s3.amazonaws.com",
  "region": "us-west-2",
  "bucket": "my-chat-archive",
  "access_key_id": "YOUR_ACCESS_KEY",
  "secret_access_key": "YOUR_SECRET_KEY",
  "use_ssl": true,
  "path_prefix": "NiteChat/"
}
```

##### WebDAV配置示例
```json
{
  "url": "https://webdav.example.com",
  "username": "admin",
  "password": "password",
  "path_prefix": "/chat_archive"
}
```

##### Local配置示例
```json
{
  "base_path": "pb_data/archived_messages"
}
```

## API 端点

### Consumer状态
```
GET /api/consumer/status
```

返回consumer的运行状态：
```json
{
  "running": true,
  "connected": true,
  "subscriptions": 1,
  "consumers": [
    {
      "name": "chat_persister"
    }
  ]
}
```

### 获取持久化的消息
```
GET /api/messages/persisted?channel=general&limit=50
```

从PocketBase数据库中获取已持久化的消息。

参数：
- `channel` (可选): 频道名称
- `limit` (可选): 返回消息数量，默认50

### 归档统计
```
GET /api/messages/archive/stats
```

返回归档统计信息：
```json
{
  "total_messages": 1000,
  "archived_messages": 300,
  "active_messages": 700
}
```

## 工作流程

### 1. 消息发布流程
```
用户发送消息 → API接收 → 发布到NATS → JetStream存储
                                              ↓
                                    Durable Consumer消费
                                              ↓
                                    PocketBase数据库持久化
                                              ↓
                                    (可选) 归档到S3/WebDAV
```

### 2. Consumer启动流程
```
PocketBase启动 → Orchestrator初始化
                      ↓
                 启动NATS实例
                      ↓
                 配置JetStream
                      ↓
           启动MessageConsumer (chat_persister)
                      ↓
            连接到CHAT_MESSAGES Stream
                      ↓
                开始消费消息
```

## 使用示例

### 1. 基本使用
系统启动后，Consumer会自动开始工作，无需额外配置。所有通过API发送的消息都会自动持久化。

### 2. 配置S3归档

通过PocketBase Admin界面或API创建归档配置：

```bash
# 使用curl创建S3归档配置
curl -X POST http://localhost:8090/api/collections/archive_config/records \
  -H "Content-Type: application/json" \
  -d '{
    "name": "S3 Archive",
    "type": "s3",
    "enabled": true,
    "config": {
      "endpoint": "s3.amazonaws.com",
      "region": "us-west-2",
      "bucket": "my-chat-archive",
      "access_key_id": "YOUR_KEY",
      "secret_access_key": "YOUR_SECRET",
      "use_ssl": true
    },
    "archive_after_days": 30
  }'
```

### 3. 查询历史消息

```bash
# 获取general频道的消息
curl http://localhost:8090/api/messages/persisted?channel=general&limit=100

# 获取所有消息
curl http://localhost:8090/api/messages/persisted

# 查看归档统计
curl http://localhost:8090/api/messages/archive/stats
```

## 容错机制

### 1. 自动重连
- NATS断连后自动重连
- 保留消费位置，不会丢失消息

### 2. 消息确认
- 只有成功写入数据库后才ACK
- 失败的消息会重新投递

### 3. 幂等性保证
- 通过`message_id`去重
- 防止消息重复存储

## 性能考虑

### 1. 批量处理
- Consumer配置了`MaxAckPending: 1000`
- 支持并发处理多条消息

### 2. 索引优化
- 关键字段都建立了索引
- 查询性能得到保障

### 3. 归档策略
- 支持按时间归档旧消息
- 释放数据库存储空间
- 保留归档位置便于查询

## 监控和调试

### 查看Consumer日志
```bash
# 启动时的日志
[Orchestrator] Starting message consumer...
[Consumer] Successfully connected to NATS
[Consumer] Created durable consumer 'chat_persister' on stream 'CHAT_MESSAGES'
[Consumer] Started consuming messages from 'chat_persister'

# 消息处理日志
[Consumer] Persisted message abc-123 (seq: 1, channel: general, user: Alice)
```

### 检查Consumer状态
```bash
curl http://localhost:8090/api/consumer/status
```

## 未来扩展

### 待实现的功能

1. **S3/WebDAV完整实现**
   - 需要添加AWS SDK和WebDAV客户端依赖
   - 实现实际的上传/下载/删除操作

2. **自动归档调度器**
   - 定期扫描旧消息
   - 自动归档到配置的存储

3. **归档消息查询**
   - 支持查询已归档的消息
   - 自动从S3/WebDAV加载

4. **消息压缩**
   - 归档前压缩消息
   - 节省存储空间

5. **多Consumer支持**
   - 支持为不同频道配置不同的Consumer
   - 实现消息分流处理

## 依赖包

当前使用的包：
```go
github.com/nats-io/nats.go
github.com/pocketbase/pocketbase
```

未来需要添加（用于完整实现归档功能）：
```go
github.com/aws/aws-sdk-go-v2/service/s3  // S3支持
github.com/studio-b12/gowebdav           // WebDAV支持
```

## 故障排查

### Consumer无法启动
1. 检查NATS服务是否正常运行
2. 确认JetStream已启用
3. 查看日志中的错误信息

### 消息未持久化
1. 检查Consumer状态：`GET /api/consumer/status`
2. 查看PocketBase日志
3. 确认`chat_messages`集合已创建

### 归档失败
1. 检查归档配置是否正确
2. 验证S3/WebDAV凭证
3. 查看归档日志输出

## 总结

Durable Consumer系统为NiteChat提供了可靠的消息持久化能力，确保：
- ✅ 消息不会丢失
- ✅ 支持服务重启后继续消费
- ✅ 预留了S3/WebDAV归档能力
- ✅ 提供了完整的API接口
- ✅ 具备良好的容错机制

通过这个系统，你可以安全地存储所有聊天记录，并在需要时进行查询和归档管理。

