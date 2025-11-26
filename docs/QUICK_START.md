# 🚀 LiteMsg 快速开始

## 生产模式（一键启动）

```bash
./start.sh
```

访问: http://localhost:8090

---

## 开发模式（推荐）

### 终端 1 - 后端
```bash
go run cmd/main.go serve
```

### 终端 2 - 前端
```bash
cd frontend
pnpm run dev
```

访问: http://localhost:5173

---

## 端口说明

| 服务 | 端口 | 说明 |
|------|------|------|
| 前端开发服务器 | 5173 | Vite (仅开发模式) |
| 后端 API | 8090 | PocketBase + 静态文件 |
| NATS TCP | 4222 | NATS 原生协议 |
| NATS WebSocket | 8223 | 浏览器 WebSocket |

---

## 代理配置（开发模式）

**位置:** `frontend/proxy.config.ts`

```typescript
{
  '/api': {
    target: 'http://localhost:8090',
    changeOrigin: true,
  }
}
```

**作用:** 将 `/api/*` 请求从 `localhost:5173` 代理到 `localhost:8090`

**好处:** 避免 CORS 跨域问题

---

## 测试 API

```bash
# 获取频道
curl http://localhost:8090/api/channels

# 创建频道（需要签名认证）
curl -X POST http://localhost:8090/api/channels \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{"name":"test","description":"Test"}'

# 发送消息到频道（需要签名认证）
curl -X POST http://localhost:8090/api/channel-messages \
  -H "Content-Type: application/json" \
  -H "X-Pubkey: YOUR_PUBKEY" \
  -H "X-Signature: YOUR_SIGNATURE" \
  -H "X-Timestamp: $(date +%s)" \
  -d '{"channel_id":"channel_id","content":"Hi!","type":"text"}'
```

---

## 目录结构

```
LiteMsg/
├── cmd/main.go              # Go 入口
├── internal/
│   ├── api/routes.go        # API 路由注册
│   └── api/routes/          # 具体路由处理
│       ├── auth.go          # 认证
│       ├── channels.go      # 频道管理
│       ├── channel_messages.go  # 频道消息
│       └── nats_kv.go       # NATS KV 存储
├── frontend/
│   ├── src/
│   │   ├── components/dashboard/  # 仪表板组件
│   │   ├── hooks/useWebSocketClient.ts # NATS Hook
│   │   └── lib/api.ts        # API 调用
│   ├── vite.config.ts       # Vite 配置
│   └── proxy.config.ts      # 代理配置 ⭐
└── start.sh                 # 启动脚本
```

---

## 关键文件

| 文件 | 用途 |
|------|------|
| `frontend/proxy.config.ts` | 开发代理配置 |
| `frontend/vite.config.ts` | Vite 构建配置 |
| `frontend/src/hooks/useWebSocketClient.ts` | NATS 客户端 |
| `frontend/src/lib/api.ts` | API 调用封装 |
| `internal/api/routes.go` | API 路由注册 |
| `internal/nats/client.go` | NATS 客户端 |
| `internal/nats/kv_manager.go` | NATS KV 存储 |

---

## 常用命令

```bash
# 构建前端
cd frontend && pnpm run build

# 启动开发服务器
cd frontend && pnpm run dev

# 启动后端
go run cmd/main.go serve

# 编译后端
go build -o bin/NiteChat cmd/main.go

# 运行编译后的程序
./bin/NiteChat serve
```

---

## 故障排除

### 问题：前端无法连接后端

**解决:**
1. 确保后端在运行: `curl http://localhost:8090/api/channels`
2. 检查代理配置: `cat frontend/proxy.config.ts`
3. 重启前端: `Ctrl+C` 后重新运行 `pnpm run dev`

### 问题：WebSocket 连接失败

**解决:**
1. 确保 NATS 端口开启: `netstat -ln | grep 8223`
2. 查看后端日志中的 NATS 启动信息
3. 检查防火墙设置

### 问题：创建频道失败

**原因:** 频道名已存在

**解决:** 使用不同的频道名

---

## 详细文档

- 📖 [完整开发指南](DEVELOPMENT.md)
- 🎯 [功能说明](CHAT_FEATURES.md)
- 🛠️ [故障排除](TROUBLESHOOTING.md)
- 📋 [设置指南](CHAT_SETUP.md)
- 💻 [前端开发模式](frontend/DEV_MODE.md)

---

## 🎉 开始使用

选择一种方式启动：

**新手推荐:**
```bash
./start.sh
```

**开发者推荐:**
```bash
# 终端 1
go run cmd/main.go serve

# 终端 2
cd frontend && pnpm run dev
```

Happy coding! 🚀

