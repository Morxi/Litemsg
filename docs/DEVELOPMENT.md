# LiteMsg 开发指南

## 🎯 快速开始

### 方式一：生产模式（推荐新手）

一键启动，前后端在同一端口：

```bash
./start.sh
```

或手动：

```bash
# 构建前端
cd frontend
pnpm install
pnpm run build
cd ..

# 启动后端（会自动提供前端静态文件）
go run cmd/main.go serve
```

访问: http://localhost:8090

### 方式二：开发模式（推荐开发者）

前后端分离，支持热更新：

**终端 1 - 启动后端：**
```bash
go run cmd/main.go serve
```

**终端 2 - 启动前端：**
```bash
cd frontend
pnpm install
pnpm run dev
```

访问: http://localhost:5173

## 📁 项目结构

```
LiteMsg/
├── cmd/                        # Go 应用入口
│   └── main.go                 # 主程序文件
├── internal/                   # Go 内部包
│   ├── api/
│   │   ├── routes.go           # 主路由注册
│   │   ├── routes/             # 具体路由处理
│   │   │   ├── auth.go         # 认证相关
│   │   │   ├── channels.go     # 频道管理
│   │   │   ├── messages.go     # 消息处理
│   │   │   ├── channel_messages.go  # 频道消息
│   │   │   ├── conversation_messages.go  # 私聊消息
│   │   │   ├── nats_kv.go      # NATS KV 存储
│   │   │   └── federation.go   # 联邦功能
│   │   └── dto/                # 数据传输对象
│   ├── nats/
│   │   ├── client.go           # NATS 客户端
│   │   ├── manager.go          # NATS 管理器
│   │   ├── kv_manager.go       # KV 存储
│   │   ├── temp_channel_manager.go  # 临时频道
│   │   └── consumer.go         # 消息消费
│   ├── auth/                   # 认证模块
│   ├── session/                # 会话管理
│   ├── federation/             # 联邦功能
│   └── bootstrap/
│       └── schema.go           # 数据库架构
├── frontend/                   # React 前端
│   ├── src/
│   │   ├── hooks/
│   │   │   ├── useWebSocketClient.ts    # NATS 客户端 Hook
│   │   │   ├── useSavedMessages.ts # 保存消息
│   │   │   └── useUserSession.ts   # 用户会话
│   │   ├── components/
│   │   │   ├── ui/                 # shadcn/ui 组件
│   │   │   ├── dashboard/           # 仪表板组件
│   │   │   └── SystemNotifications.tsx
│   │   ├── lib/
│   │   │   ├── api.ts           # API 调用
│   │   │   ├── crypto.ts        # 加密功能
│   │   │   ├── nats.ts          # NATS 客户端
│   │   │   └── message.ts       # 消息处理
│   │   ├── context/
│   │   │   └── CryptoAuthContext.tsx
│   │   └── pages/
│   └── package.json
├── pb_data/                    # PocketBase 数据
├── start.sh                    # 一键启动脚本
└── docs/                       # 文档
```

## 🔧 开发模式详解

### 为什么需要代理？

开发模式下：
- 前端运行在 `localhost:5173` (Vite)
- 后端运行在 `localhost:8090` (Go)

直接从前端调用后端会遇到 **CORS 跨域问题**。

### 代理配置

`frontend/proxy.config.ts` 配置了开发代理：

```typescript
export const proxyConfig = {
  '/api': {
    target: 'http://localhost:8090',  // 代理到后端
    changeOrigin: true,
    secure: false,
  },
};
```

### 请求流程

```
开发模式:
Browser → localhost:5173/api/channels
         → Vite Proxy
         → localhost:8090/api/channels
         → Go Backend

生产模式:
Browser → localhost:8090/api/channels
         → Go Backend (直接)
```

## 🛠️ 技术栈

### 后端
- **Go 1.24** - 编程语言
- **PocketBase** - 后端框架
- **NATS Server 2.12** - 消息系统（嵌入式）
- **SQLite** - 数据库

### 前端
- **React 18** - UI 框架
- **TypeScript** - 类型安全
- **Vite** - 构建工具
- **TailwindCSS** - 样式
- **shadcn/ui** - UI 组件库
- **nats.ws** - NATS WebSocket 客户端
- **Lucide React** - 图标库

## 📝 开发工作流

### 1. 后端开发

```bash
# 修改 Go 代码
vim internal/api/routes/auth.go  # 修改认证相关
vim internal/nats/client.go      # 修改 NATS 客户端

# 重启服务器（Go 不支持热更新）
# Ctrl+C 停止
go run cmd/main.go serve
```

### 2. 前端开发

```bash
# 修改 React 代码
vim frontend/src/components/dashboard/ChatInterface.tsx
vim frontend/src/lib/api.ts     # 修改 API 调用

# Vite 会自动热更新，无需重启
# 浏览器会自动刷新
```

### 3. 数据库修改

```bash
# 修改架构
vim internal/bootstrap/schema.go

# 删除旧数据（开发环境）
rm -rf pb_data/data.db

# 重启后端，会重新创建
go run cmd/main.go serve
```

## 🧪 测试

### API 测试

```bash
# 获取频道列表
curl http://localhost:8090/api/channels

# 创建频道（需要签名认证）
curl -X POST http://localhost:8090/api/channels \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{"name":"test","description":"Test channel"}'

# 发送消息到频道
curl -X POST http://localhost:8090/api/channel-messages \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{"channel_id":"channel_id","content":"Hello!","type":"text"}'
```

### NATS 测试

```bash
# 安装 NATS CLI
# 已在 shell.nix 中

# 订阅所有聊天消息
nats sub "chat.>"

# 发布测试消息
nats pub chat.general '{"id":"1","channel":"general","nickname":"Test","content":"Hi","timestamp":"2024-01-01T00:00:00Z"}'
```

### 前端测试

```bash
cd frontend

# 类型检查
pnpm run type-check

# 构建测试
pnpm run build

# 预览构建结果
pnpm run preview
```

## 🐛 调试

### 后端调试

```bash
# 使用 Delve 调试器
dlv debug cmd/main.go -- serve

# 或使用 VSCode
# 安装 Go 扩展，按 F5
```

### 前端调试

```bash
# 浏览器开发者工具 (F12)
# - Console: 查看日志
# - Network: 查看请求
# - React DevTools: 查看组件状态
```

### NATS 调试

```bash
# 查看 NATS 服务器日志
# 在后端输出中查找 NATS 相关日志

# 检查连接
nats server check --server=ws://localhost:8223

# 监控消息
nats sub ">"  # 订阅所有消息
```

## 📊 性能监控

### 前端性能

```bash
# Lighthouse 测试
pnpm run build
pnpm run preview
# 在 Chrome DevTools 中运行 Lighthouse
```

### 后端性能

```bash
# Go pprof
# 添加 import _ "net/http/pprof"
# 访问 http://localhost:6060/debug/pprof/

# 内存分析
go tool pprof http://localhost:6060/debug/pprof/heap

# CPU 分析
go tool pprof http://localhost:6060/debug/pprof/profile
```

## 🚀 部署

### 构建生产版本

```bash
# 1. 构建前端
cd frontend
pnpm run build

# 2. 构建后端
cd ..
go build -o bin/NiteChat cmd/main.go

# 3. 运行
./bin/NiteChat serve
```

### Docker 部署（可选）

```dockerfile
# Dockerfile
FROM golang:1.24-alpine AS backend-builder
WORKDIR /app
COPY go.* ./
RUN go mod download
COPY . .
RUN go build -o NiteChat cmd/main.go

FROM node:20-alpine AS frontend-builder
WORKDIR /app
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

FROM alpine:latest
WORKDIR /app
COPY --from=backend-builder /app/NiteChat .
COPY --from=frontend-builder /app/dist ./frontend/dist
EXPOSE 8090 4222 8223
CMD ["./NiteChat", "serve"]
```

## 📚 推荐阅读

### Go 相关
- [PocketBase 文档](https://pocketbase.io/docs/)
- [NATS 文档](https://docs.nats.io/)
- [Effective Go](https://go.dev/doc/effective_go)

### 前端相关
- [React 文档](https://react.dev/)
- [Vite 文档](https://vitejs.dev/)
- [TailwindCSS 文档](https://tailwindcss.com/)
- [shadcn/ui 文档](https://ui.shadcn.com/)

## 🎓 学习资源

### 视频教程
- [Go 教程](https://www.youtube.com/watch?v=YS4e4q9oBaU)
- [React 教程](https://www.youtube.com/watch?v=Tn6-PIqc4UM)
- [NATS 教程](https://www.youtube.com/watch?v=hjXIUPZ7ArA)

### 示例项目
- 查看 `frontend/src/pages/Dashboard.tsx` 了解 React + NATS
- 查看 `internal/api/routes.go` 了解 Go API 设计

## 💡 最佳实践

### Go 代码
- ✅ 使用有意义的变量名
- ✅ 错误处理不要忽略
- ✅ 使用 context 管理超时
- ✅ 添加注释说明复杂逻辑

### React 代码
- ✅ 使用 TypeScript 类型
- ✅ 组件保持小而专注
- ✅ 自定义 Hook 复用逻辑
- ✅ 避免过度渲染

### NATS 使用
- ✅ 使用有意义的 subject 命名
- ✅ 正确处理订阅清理
- ✅ 实现错误重试机制
- ✅ 监控连接状态

## 🤝 贡献指南

1. Fork 项目
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

## ❓ 常见问题

### Q: 为什么前端连接不上后端？
A: 确保后端在运行，检查代理配置，查看浏览器控制台错误。

### Q: 为什么 WebSocket 连接失败？
A: 检查 NATS 服务器是否在 8223 端口运行，查看防火墙设置。

### Q: 如何添加新的 API 端点？
A: 在 `internal/api/routes/` 目录创建新的路由文件，在 `internal/api/routes.go` 中注册路由。

### Q: 如何添加新的前端页面？
A: 在 `frontend/src/components/` 创建新组件，更新相关路由配置。

## 📞 获取帮助

- 查看 [故障排除文档](TROUBLESHOOTING.md)
- 查看 [功能文档](CHAT_FEATURES.md)
- 提交 GitHub Issue
- 查看项目 Wiki

---

祝你开发愉快！🎉

