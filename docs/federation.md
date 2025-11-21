# LiteMsg 联邦网络配置指南

## 概述

LiteMsg支持联邦网络，允许不同站点之间互相连接并交换消息。每个站点通过ed25519公钥/私钥对进行身份验证，用户可以通过`nickname@sitename`格式进行跨站点通信。

## 站点配置

### 1. 设置站点名称

站点名称在PocketBase的`app_config`集合中配置：

```json
{
  "key": "site_name",
  "value": "litmsg.local"
}
```

可以通过环境变量设置：
```bash
export SITE_NAME="your-site.domain.com"
```

### 2. DNS配置

#### SRV记录配置 (推荐)

为了支持自动发现，为您的站点创建SRV记录：

```dns
_nats._tcp.your-site.domain.com. 3600 IN SRV 10 10 4222 nats-server.your-site.domain.com.
```

#### A记录配置

如果没有SRV记录，系统会回退到标准DNS解析：

```dns
your-site.domain.com. 3600 IN A 192.168.1.100
```

### 3. 联邦站点配置

在PocketBase的`federated_sites`集合中添加要连接的站点：

```json
{
  "name": "remote-site.example.com",
  "description": "Remote LiteMsg instance",
  "enabled": true,
  "auto_connect": true,
  "connection_urls": ["nats://remote-site.example.com:4222"],
  "connect_timeout": 10,
  "max_reconnects": 5,
  "last_connected": null
}
```

## 用户注册

### 创建用户时自动添加站点后缀

当用户注册时，系统会自动添加站点名称：

- 用户输入：`alice`
- 系统生成：`alice@litmsg.local`

### 跨站点用户注册

用户也可以直接输入联邦昵称：

- 用户输入：`bob@remote-site.example.com`
- 系统识别为远程站点用户

## 消息传递

### 1. 站点内消息

站点内消息直接通过本地NATS传递，无需联邦网络。

### 2. 跨站点消息

跨站点消息通过联邦网络传递：

```
alice@litmsg.local 发送消息 -> NATS (local) -> 联邦网络 -> NATS (remote) -> bob@remote-site.example.com
```

### 3. 消息验证

所有消息都通过ed25519签名验证：

- 本地消息：使用用户存储的公钥验证
- 联邦消息：验证发送者的签名和站点身份

## API接口

### 联邦状态查询

```bash
GET /api/federation/status
```

返回当前站点的联邦网络状态：

```json
{
  "current_site": "litmsg.local",
  "connected": true,
  "sites": {
    "remote-site.example.com": {
      "active": true,
      "last_seen": "2024-01-15T10:30:00Z",
      "connected": true
    }
  },
  "total_sites": 1
}
```

### 连接到联邦站点

```bash
POST /api/federation/sites/{siteName}/connect
```

### 断开联邦连接

```bash
POST /api/federation/sites/{siteName}/disconnect
```

### 测试连接

```bash
POST /api/federation/sites/{siteName}/test
```

### 广播消息

```bash
POST /api/federation/broadcast
{
  "message": "System announcement",
  "subject": "federation.announcement"
}
```

## NATS配置

### 本地NATS服务器

每个LiteMsg实例运行自己的NATS服务器：

```yaml
# PocketBase中的nats_instances配置
{
  "name": "default",
  "host": "0.0.0.0",
  "port": 4222,
  "http_port": 8222,
  "enable_jetstream": true,
  "store_dir": "pb_data/nats_stream",
  "enabled": true
}
```

### 联邦连接

联邦连接通过独立的NATS客户端建立：

```go
// 连接到远程站点
connection, err := federationManager.ConnectToFederatedSite(ctx, "remote-site.example.com")
```

## 安全考虑

### 1. 密钥管理

- 每个用户拥有唯一的ed25519密钥对
- 私钥在客户端存储，不在服务器传输
- 服务器只存储公钥用于验证

### 2. 站点验证

- 站点名称通过DNS验证
- 支持SRV记录自动发现
- 防止DNS劫持攻击

### 3. 消息完整性

- 所有消息都进行签名验证
- 防止消息篡改
- 支持消息溯源

## 故障处理

### 连接失败

```bash
# 检查网络连接
ping remote-site.example.com

# 检查SRV记录
dig _nats._tcp.remote-site.example.com SRV

# 检查NATS服务器状态
curl http://remote-site.example.com:8222/varz
```

### 消息丢失

- JetStream提供消息持久化
- 支持消息重试机制
- 自动重连断开的连接

## 示例配置

### 两个站点互连

#### 站点A (site-a.example.com)

```json
// app_config
{"key": "site_name", "value": "site-a.example.com"}

// federated_sites
{
  "name": "site-b.example.com",
  "enabled": true,
  "auto_connect": true
}
```

#### 站点B (site-b.example.com)

```json
// app_config
{"key": "site_name", "value": "site-b.example.com"}

// federated_sites
{
  "name": "site-a.example.com",
  "enabled": true,
  "auto_connect": true
}
```

#### DNS记录

```dns
; 站点A
_nats._tcp.site-a.example.com. 3600 IN SRV 10 10 4222 nats-a.site-a.example.com.
nats-a.site-a.example.com. 3600 IN A 192.168.1.100

; 站点B
_nats._tcp.site-b.example.com. 3600 IN SRV 10 10 4222 nats-b.site-b.example.com.
nats-b.site-b.example.com. 3600 IN A 192.168.1.101
```

这样就建立了一个基本的联邦网络，两个站点之间可以互相通信。