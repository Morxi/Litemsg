# NATS NKeys 设置指南

本指南提供了两种方式来设置NATS NKeys认证：自动生成方式（开发环境）和nsc工具链方式（生产环境）。

## 🚀 方式一：自动生成模式（开发环境）

### 快速开始

1. **启用NKeys认证**：
   ```env
   # init_config.env
   NATS_ENABLE_NKEYS_AUTH=true
   NATS_NKEYS_MODE=auto_generate
   ```

2. **启动应用**：
   ```bash
   ./main serve --dev
   ```

3. **查看生成的密钥**：
   ```bash
   ls -la pb_data/nats/keys/
   # operator.nk
   # system_account.nk
   # system_user.nk
   ```

### 特点
- ✅ 零配置，开箱即用
- ✅ 自动生成operator、account、user三种密钥
- ✅ 适合开发测试环境
- ⚠️  不适合生产环境（缺少完整的信任链）

---

## 🏢 方式二：nsc工具链模式（生产环境推荐）

### 第一步：准备NATS密钥基础设施

#### 1. 安装nsc工具
```bash
# Linux x64
curl -L https://github.com/nats-io/nsc/releases/latest/download/nsc-linux-amd64.zip -o nsc.zip
unzip nsc.zip
chmod +x nsc
sudo mv nsc /usr/local/bin/

# macOS
brew install nats-io/nsc/nsc

# Windows
# 从 https://github.com/nats-io/nsc/releases 下载对应版本
```

#### 2. 初始化环境
```bash
# 初始化运营商（代表你的组织）
./nsc add operator --name "MOXI_OPS"

# 初始化账户（代表你的应用）
./nsc add account --name "POCKETBASE_APP"

# 导出Account的签名私钥 - 重要！
./nsc list keys --show-seeds --account POCKETBASE_APP
```

**记录下生成的SAAN...开头的种子密钥**，例如：
```
Seed: SAANZM5LIZ7P4C32ZPZPXVT6LMRBCTQVU4V72JXO7Z7KJPN6L3K5V2Q54
```

#### 3. 生成应用服务用户
```bash
# 为后端服务生成用户
./nsc add user --account POCKETBASE_APP --name "backend_service"

# 为前端客户端生成用户
./nsc add user --account POCKETBASE_APP --name "frontend_client"

# 可选：为特定功能生成用户
./nsc add user --account POCKETBASE_APP --name "message_publisher"
./nsc add user --account POCKETBASE_APP --name "message_subscriber"
```

#### 4. 设置用户权限
```bash
# 为后端服务设置完整权限
./nsc add user --account POCKETBASE_APP --name "backend_service" \
  --allow-pub ">", \
  --allow-sub ">", \
  --allow-pubsub ">"

# 为前端客户端设置受限权限
./nsc add user --account POCKETBASE_APP --name "frontend_client" \
  --allow-pub "chat.>", \
  --allow-sub "chat.>", \
  --allow-sub "system.>"

# 为消息发布者设置发布权限
./nsc add user --account POCKETBASE_APP --name "message_publisher" \
  --allow-pub "chat.>", \
  --allow-sub "system.events.>"
```

#### 5. 生成NATS Server配置
```bash
# 生成resolver配置文件
./nsc generate config --mem-resolver --config-file ./resolver.conf

# 复制到应用目录
mkdir -p pb_data/nats
cp ./resolver.conf pb_data/nats/
```

### 第二步：配置应用

1. **更新init_config.env**：
   ```env
   # 启用NKeys认证
   NATS_ENABLE_NKEYS_AUTH=true

   # 使用nsc工具链模式
   NATS_NKEYS_MODE=nsc_provided

   # 设置Account签名密钥（从第一步获取的SAAN...密钥）
   NATS_ACCOUNT_SIGNING_KEY=SAANZM5LIZ7P4C32ZPZPXVT6LMRBCTQVU4V72JXO7Z7KJPN6L3K5V2Q54

   # 设置resolver配置文件路径
   NATS_RESOLVER_CONF=pb_data/nats/resolver.conf

   # 设置账户JWT目录（包含由nsc生成的JWT文件）
   NATS_ACCOUNTS_JWT_DIR=pb_data/nats/accounts

   # 启用详细日志
   NATS_ENABLE_NKEYS_LOGGING=true
   ```

2. **复制JWT文件**：
   ```bash
   # 复制nsc生成的JWT文件到应用目录
   mkdir -p pb_data/nats/accounts
   cp ~/.nsc/nats/POCKETBASE_APP/*.jwt pb_data/nats/accounts/
   ```

### 第三步：启动和验证

1. **启动应用**：
   ```bash
   ./main serve --dev
   ```

2. **查看日志**：
   ```
   [NKeysAuth] Using nsc_provided mode
   [NKeysAuth] Loaded account signing key from config
   [NATSServer] NKeys authentication configured with resolver
   ```

---

## 🔧 客户端连接示例

### Go客户端连接
```go
package main

import (
    "fmt"
    "github.com/nats-io/nats.go"
)

func main() {
    // 使用backend_service用户的密钥连接
    nc, err := nats.Connect("nats://localhost:4222",
        nats.UserCredentials("path/to/backend_service.creds"))
    if err != nil {
        panic(err)
    }
    defer nc.Close()

    fmt.Println("Connected to NATS with NKeys authentication")
}
```

### 生成客户端凭证
```bash
# 为特定用户生成凭证文件
./nsc generate creds --account POCKETBASE_APP --name backend_service > backend_service.creds

# 或者临时生成用户凭证
./nsc add user --account POCKETBASE_APP --name "temp_user" --max-payload 1MB
./nsc generate creds --account POCKETBASE_APP --name temp_user > temp_user.creds
```

---

## 🔒 安全最佳实践

### 1. 密钥管理
- **绝不要**将种子密钥（Seed）提交到版本控制系统
- **使用**环境变量或密钥管理系统存储敏感密钥
- **定期轮换**密钥，特别是生产环境的密钥

### 2. 权限控制
```bash
# 最小权限原则
./nsc add user --account POCKETBASE_APP --name "readonly_user" \
  --allow-sub "chat.>", \
  --allow-pub "chat.readonly>"
```

### 3. 审计和监控
```env
# 启用详细的认证日志
NATS_ENABLE_NKEYS_LOGGING=true
NATS_LOG_AUTH_FAILURES=true
NATS_LOG_AUTH_SUCCESS=true
```

---

## 🆚 两种模式对比

| 特性 | auto_generate模式 | nsc_provided模式 |
|------|------------------|-----------------|
| **部署复杂度** | 极低 | 中等 |
| **安全性** | 基础 | 企业级 |
| **权限控制** | 无 | 细粒度 |
| **多租户支持** | 无 | 完整支持 |
| **密钥轮换** | 困难 | 简单 |
| **审计能力** | 基础 | 完整 |
| **推荐环境** | 开发/测试 | 生产/企业 |

---

## 🚨 故障排除

### 常见问题

1. **"Cannot resolve account"错误**
   ```bash
   # 检查resolver.conf文件是否存在
   ls -la pb_data/nats/resolver.conf

   # 检查JWT文件是否正确放置
   ls -la pb_data/nats/accounts/
   ```

2. **"Invalid user credentials"错误**
   ```bash
   # 验证用户密钥是否正确
   ./nsc list users --account POCKETBASE_APP

   # 重新生成用户凭证
   ./nsc generate creds --account POCKETBASE_APP --name backend_service > backend_service.creds
   ```

3. **权限被拒绝**
   ```bash
   # 检查用户权限设置
   ./nsc describe user --account POCKETBASE_APP backend_service

   # 更新用户权限
   ./nsc update user --account POCKETBASE_APP --name backend_service \
     --allow-pub ">", --allow-sub ">"
   ```

---

## 📚 相关资源

- [NATS Security Documentation](https://docs.nats.io/running-a-nats-service/configuration/securing_nats)
- [NKeys CLI Reference](https://docs.nats.io/nats-tools/nsc)
- [JWT Token Reference](https://docs.nats.io/running-a-nats-service/configuration/securing_nats/jwt)
- [NATS Connection Security](https://docs.nats.io/using-nats/developer/security)

---

**推荐**: 生产环境强烈建议使用 `nsc_provided` 模式，配合完整的密钥管理流程和安全策略。