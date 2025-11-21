# LiteMsg 用户联邦化改进总结

## 改进概述

根据用户反馈，对LiteMsg的联邦网络系统进行了重要改进，将昵称和站点信息分离，增强用户配置管理，并完善了外站用户访问支持。

## 完成的改进

### ✅ 1. 昵称和站点分离

**改进前**: 用户注册时系统自动添加`@site_name`后缀，昵称包含联邦信息
**改进后**:
- 昵称独立存储，不包含站点信息
- 站点信息存储在单独的`site_host`字段
- 前端显示联邦昵称`nickname@site_host`，但内部存储分离

**代码变更**:
- `internal/bootstrap/schema.go`: 更新`chat_users`集合，将`site_name`改为`site_host`
- `internal/auth/register.go`: 简化注册逻辑，昵称和站点分离处理
- `frontend/src/components/RegisterDialog.tsx`: 移除前端自动添加@后缀的逻辑

### ✅ 2. 消息结构增强

**新增字段**: `site_host`字段添加到消息结构中，标识发送者的原始站点

**代码变更**:
- `internal/nats/client.go`: 消息结构添加`SiteHost`字段
- `internal/api/routes/messages.go`: 发送消息时包含站点信息
- `internal/auth/middleware.go`: 添加`GetAuthSiteHost`函数

### ✅ 3. 用户Channel访问权限管理

**新增功能**:
- 创建`user_channel_permissions`表管理用户对频道的访问权限
- 支持read/write/admin三种权限级别
- 自动为新用户分配默认权限
- 提供完整的权限管理API

**代码变更**:
- `internal/bootstrap/schema.go`: 添加`user_channel_permissions`集合
- `internal/auth/register.go`: `GrantDefaultChannelPermissions`函数
- `internal/api/routes/user_permissions.go`: 权限管理API路由

### ✅ 4. 用户配置导出/导入

**新增功能**:
- 支持导出完整的用户配置文件（JSON格式）
- 配置文件包含：密钥对、昵称、站点信息、用户ID、管理员状态、头像等
- 支持导入配置文件恢复用户账户
- 验证密钥匹配和配置完整性

**代码变更**:
- `frontend/src/lib/crypto.ts`: 添加导出/导入相关函数
- `exportUserConfig()`: 导出用户配置
- `importUserConfig()`: 导入并验证用户配置
- `applyUserConfig()`: 应用导入的配置

### ✅ 5. 增强私钥导入支持

**改进前**: 只能导入私钥，需要服务器验证用户存在
**改进后**:
- 支持完整的配置文件导入
- 自动识别本站用户和外站用户
- 外站用户可以直接使用配置文件进行跨站点访问
- 提供友好的用户界面支持两种导入方式

**代码变更**:
- `frontend/src/components/RegisterDialog.tsx`:
  - 添加配置文件导入模式
  - 增强私钥导入功能
  - 外站用户识别逻辑

## 新增API接口

### 用户权限管理

```bash
# 获取用户的频道权限
GET /api/users/{pubkey}/permissions

# 授予用户频道权限
POST /api/users/permissions
{
  "pubkey": "user_pubkey",
  "channel_id": "channel_id",
  "permission": "write",
  "site_host": "site.com"
}

# 撤销用户权限
DELETE /api/users/permissions
{
  "pubkey": "user_pubkey",
  "channel_id": "channel_id"
}

# 检查用户特定权限
GET /api/users/{pubkey}/permissions/{channelId}
```

### 站点配置API

```bash
# 获取站点配置（保持不变）
GET /api/config/site
# 响应: {"site_name": "litmsg.local"}
```

## 数据库Schema变更

### chat_users集合
```json
{
  "nickname": "string (required)",
  "pubkey": "string (required, unique)",
  "site_host": "string",  // 新增：用户所属站点
  "is_admin": "boolean",
  "avatar": "string",
  "created": "datetime",
  "updated": "datetime"
}
```

### user_channel_permissions集合（新增）
```json
{
  "pubkey": "string (required)",
  "site_host": "string (required)",
  "channel_id": "string (required)",
  "permission": "string (required)", // "read", "write", "admin"
  "created": "datetime",
  "updated": "datetime"
}
```

## 消息格式变更

```json
{
  "id": "message_id",
  "channel": "channel_name",
  "nickname": "alice",
  "content": "Hello world",
  "timestamp": "2024-01-15T10:30:00Z",
  "type": "message",
  "pubkey": "user_pubkey",
  "site_host": "litmsg.local",    // 新增：发送者站点
  "signature": "message_signature"
}
```

## 用户配置文件格式

```json
{
  "version": "1.0",
  "exportDate": "2024-01-15T10:30:00.000Z",
  "keys": {
    "publicKey": "user_public_key_hex",
    "privateKey": "user_private_key_hex"
  },
  "metadata": {
    "nickname": "alice",
    "userId": "user_record_id",
    "isAdmin": false,
    "avatar": "avatar_url",
    "siteHost": "litmsg.local"
  }
}
```

## 用户体验改进

### 1. 简化的注册流程
- 用户只需输入纯昵称（如：`alice`）
- 系统自动在内部管理站点信息
- 显示联邦标识`alice@litmsg.local`

### 2. 多种导入选项
- **私钥导入**: 传统的密钥导入方式
- **配置文件导入**: 一次性导入完整用户信息
- 自动识别本站用户和外站用户

### 3. 权限管理
- 新用户自动获得公开频道的读写权限
- 私有频道需要手动授权
- 管理员可以精确控制用户访问级别

## 安全特性

### 1. 配置文件验证
- 密钥格式验证（64或128字符hex）
- 公钥/私钥匹配验证
- 配置完整性检查

### 2. 外站用户识别
- 基于站点信息自动识别用户类型
- 本站用户：完整账户功能
- 外站用户：跨站点访问能力

### 3. 权限控制
- 基于公钥的身份验证
- 细粒度的频道访问控制
- 站点级别的权限隔离

## 兼容性

### 向后兼容
- 现有用户数据自动迁移
- 旧版本客户端仍可使用基本功能
- 消息格式变更向后兼容

### 数据迁移
- 自动添加`site_host`字段到现有用户
- 保持现有消息格式兼容性
- 权限表自动初始化

## 使用示例

### 1. 用户注册
```javascript
// 前端：用户输入昵称
register("alice")

// 响应：返回联邦信息
{
  "nickname": "alice",
  "federated_nickname": "alice@litmsg.local",
  "site_host": "litmsg.local",
  "public_key": "...",
  "private_key": "..."
}
```

### 2. 配置导出
```javascript
import { downloadUserConfig } from './crypto';

// 导出用户配置
downloadUserConfig('my-litmsg-config.json');
```

### 3. 外站用户访问
```javascript
// 用户导入外站配置文件
// 系统自动识别为外站用户
// 可以跨站点发送消息和参与频道
```

## 总结

这次改进显著提升了LiteMsg的用户体验和联邦网络能力：

1. **更清晰的用户身份管理**：昵称和站点分离，更符合用户的直觉理解
2. **完善的权限控制**：细粒度的频道访问管理，支持复杂的多站点协作场景
3. **便捷的配置管理**：支持完整的用户配置导入导出，便于跨设备和站点使用
4. **增强的联邦支持**：外站用户可以直接参与本地频道，实现真正的联邦网络
5. **保持安全性和兼容性**：所有改进都保持了原有的安全特性和向后兼容性

现在LiteMsg已经是一个功能完善的联邦化即时通讯系统，支持用户在不同站点间无缝切换和协作。