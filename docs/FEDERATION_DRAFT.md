# LiteMsg 联邦系统设计文档 (DRAFT)

## 概述

本文档描述了LiteMsg应用中已移除的联邦系统设计。该系统支持多个LiteMsg站点之间的消息传递和用户身份验证，构建了一个分布式的消息网络。

## 架构设计

### 核心组件

#### 1. FederationManager
- **位置**: `internal/federation/manager.go`
- **功能**: 管理联邦站点的连接、消息传递和站点发现
- **主要方法**:
  - `ConnectToSite(siteName string) error` - 连接到指定站点
  - `DisconnectFromSite(siteName string) error` - 断开站点连接
  - `BroadcastMessage(message []byte) error` - 向所有连接的站点广播消息
  - `SendMessageToSite(siteName string, message []byte) error` - 向指定站点发送消息
  - `GetConnectedSites() []FederatedSite` - 获取已连接的站点列表

#### 2. DNSResolver
- **位置**: `internal/federation/dns.go`
- **功能**: 基于DNS的服务发现
- **支持类型**:
  - SRV记录: `_nats._tcp.site.domain` 用于NATS服务发现
  - A记录: 回退到标准DNS解析
- **超时配置**: 可配置的DNS查询超时

#### 3. FederatedSite 结构
```go
type FederatedSite struct {
    Name        string      `json:"name"`
    Connections []string    `json:"connections"`
    NC          *nats.Conn  `json:"-"`
    LastSeen    time.Time   `json:"last_seen"`
    Active      bool        `json:"active"`
    Reconnects  int         `json:"reconnects"`
}
```

### 数据库架构

#### federated_sites 集合
- **name**: 站点唯一标识符 (唯一索引)
- **description**: 站点描述
- **enabled**: 是否启用
- **auto_connect**: 是否自动连接
- **connection_urls**: 连接URL列表
- **connect_timeout**: 连接超时时间
- **max_reconnects**: 最大重连次数
- **last_connected**: 最后连接时间

#### chat_users 集合扩展
- **site_host**: 用户所属站点 (`nickname@sitename`)
- **复合索引**: (nickname, site_host) 用于唯一用户标识

## API 端点设计

### 站点管理
- `GET /api/federation/status` - 联邦系统状态
- `GET /api/federation/sites` - 获取所有站点列表
- `GET /api/federation/sites/{siteName}` - 获取特定站点状态
- `POST /api/federation/sites/{siteName}/connect` - 连接到站点
- `POST /api/federation/sites/{siteName}/disconnect` - 断开站点
- `POST /api/federation/sites/{siteName}/test` - 测试连接
- `GET /api/federation/current-site` - 获取当前站点配置

### 消息传递
- `POST /api/federation/broadcast` - 向所有站点广播消息

## 消息流程

### 用户标识
- 格式: `nickname@sitename`
- 示例: `alice@litmsg.local`
- 用途: 跨站点的唯一用户标识

### 消息类型

#### 1. 本地消息
```
发送方 → 本地NATS → 本地接收方
```

#### 2. 跨站点消息
```
发送方 → 本地NATS → FederationManager → 远程NATS → 远程接收方
```

### 消息验证
- 所有消息使用ed25519私钥签名
- 接收方验证签名确保消息完整性
- 防止重放攻击

## 安全特性

### DNS安全
- SRV记录验证站点身份
- 防止DNS劫持攻击
- 支持DNSSEC (未来扩展)

### 身份验证
- ed25519签名验证
- 站点间信任链
- 消息完整性保护

### 连接管理
- 自动重连机制
- 连接状态监控
- 优雅关闭处理

## 配置示例

### 站点配置
```json
{
  "name": "site1.example.com",
  "enabled": true,
  "auto_connect": true,
  "connection_urls": [
    "nats://site1.example.com:4222"
  ],
  "connect_timeout": 10,
  "max_reconnects": 5
}
```

### DNS配置
```bash
# SRV记录配置
_nats._tcp.site1.example.com. 3600 IN SRV 10 0 4222 nats.site1.example.com.
nats.site1.example.com. 3600 IN A 192.168.1.100

# A记录配置 (回退)
site1.example.com. 3600 IN A 192.168.1.100
```

## 部署架构

### 单站点部署
```
[LiteMsg Site]
    ↓
[NATS Server]
```

### 多站点联邦
```
[Site A] ←→ [Site B] ←→ [Site C]
    ↓           ↓           ↓
[NATS A]    [NATS B]    [NATS C]
```

### 混合部署
```
[Local Site] ←→ [Public Hub] ←→ [Remote Site 1]
                              ←→ [Remote Site 2]
                              ←→ [Remote Site N]
```

## 性能考虑

### 连接管理
- 每个站点维护持久NATS连接
- 连接池复用减少开销
- 自动重连避免人工干预

### 消息路由
- 直接NATS连接提供低延迟
- 本地消息无需联邦转发
- 智能路由减少网络流量

### 扩展性
- 支持数百个联邦站点
- 消息负载均衡
- 水平扩展能力

## 监控和故障排除

### 状态监控
- 站点连接状态
- 消息传递统计
- 错误率和重连次数

### 日志记录
- 连接/断开事件
- 消息传递失败
- DNS解析问题

### 故障排除
- DNS配置验证
- NATS连接测试
- 网络连通性检查

## 未来扩展

### 高级功能
- 消息加密传输
- 站点信任评级
- 智能路由优化
- 负载均衡

### 管理界面
- Web管理控制台
- 可视化站点拓扑
- 实时监控仪表板
- 自动化站点发现

### 协议升级
- 支持更多消息队列系统
- 标准联邦协议
- 向后兼容性保证

---

**注意**: 此功能已从当前代码库中移除，本文档仅用于记录设计思路，供未来参考实现。