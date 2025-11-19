# 开发模式指南

## 🚀 启动开发服务器

```bash
cd frontend
pnpm run dev
```

开发服务器将运行在: http://localhost:5173

## 🔧 代理配置

### 概述

在开发模式下，前端运行在 `localhost:5173`，后端运行在 `localhost:8090`。为了避免 CORS 问题，我们使用 Vite 的代理功能。

### 配置文件

代理配置位于 `proxy.config.ts`：

```typescript
{
  '/api': {
    target: 'http://localhost:8090',
    changeOrigin: true,
    secure: false,
  }
}
```

### 工作原理

```
浏览器请求                Vite Dev Server               后端服务器
    │                          │                            │
    │  GET /api/channels       │                            │
    │─────────────────────────>│                            │
    │                          │  GET /api/channels         │
    │                          │───────────────────────────>│
    │                          │                            │
    │                          │  Response                  │
    │                          │<───────────────────────────│
    │  Response                │                            │
    │<─────────────────────────│                            │
```

### 代理的请求

所有以 `/api` 开头的请求都会被代理到 `http://localhost:8090`：

- ✅ `/api/channels` → `http://localhost:8090/api/channels`
- ✅ `/api/messages` → `http://localhost:8090/api/messages`
- ✅ `/api/nats/status` → `http://localhost:8090/api/nats/status`

### 不被代理的请求

- ❌ `/assets/*` - 静态资源
- ❌ `/src/*` - 源代码
- ❌ 其他路径

## 📝 开发流程

### 1. 启动后端

首先启动后端服务器：

```bash
# 在项目根目录
go run cmd/main.go serve
```

后端将运行在 `http://localhost:8090`

### 2. 启动前端

在另一个终端启动前端开发服务器：

```bash
cd frontend
pnpm run dev
```

前端将运行在 `http://localhost:5173`

### 3. 访问应用

打开浏览器访问: http://localhost:5173

### 4. 开发和调试

- 前端代码修改会自动热更新（HMR）
- 后端代码修改需要重启 Go 服务器
- 代理日志会显示在 Vite 控制台

## 🔍 调试代理

### 查看代理日志

`proxy.config.ts` 配置了详细的日志输出：

```bash
Sending Request: GET /api/channels => /api/channels
Received Response: 200 /api/channels
```

### 常见问题

#### 1. 代理不工作

**症状：** API 请求返回 404 或 CORS 错误

**解决方法：**
```bash
# 检查后端是否运行
curl http://localhost:8090/api/channels

# 重启 Vite 开发服务器
pnpm run dev
```

#### 2. WebSocket 连接问题

**症状：** NATS WebSocket 连接失败

**说明：** WebSocket 连接到 `ws://localhost:8223` 不需要代理，因为它直接连接到 NATS 服务器。

**检查：**
```bash
# 确认 NATS WebSocket 端口开启
netstat -ln | grep 8223
```

#### 3. 热更新不工作

**解决方法：**
```bash
# 清除缓存并重启
rm -rf node_modules/.vite
pnpm run dev
```

## 🌐 环境配置

### 开发环境

```
前端: http://localhost:5173
后端: http://localhost:8090
NATS WebSocket: ws://localhost:8223
NATS TCP: nats://localhost:4222
```

### 生产环境

```
前端: http://localhost:8090 (由后端提供静态文件)
后端: http://localhost:8090
NATS WebSocket: ws://localhost:8223
NATS TCP: nats://localhost:4222
```

## 🛠️ 自定义代理配置

### 修改代理目标

编辑 `proxy.config.ts`：

```typescript
export const proxyConfig = {
  '/api': {
    target: 'http://192.168.1.100:8090', // 远程后端
    changeOrigin: true,
    secure: false,
  },
};
```

### 添加更多代理规则

```typescript
export const proxyConfig = {
  '/api': {
    target: 'http://localhost:8090',
    changeOrigin: true,
  },
  '/ws': {
    target: 'ws://localhost:8223',
    ws: true,
  },
};
```

### 路径重写

```typescript
export const proxyConfig = {
  '/api': {
    target: 'http://localhost:8090',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api/, '/v1/api'),
  },
};
```

## 📦 构建生产版本

```bash
# 构建
pnpm run build

# 预览构建结果
pnpm run preview
```

构建后的文件在 `dist/` 目录，由后端 Go 服务器提供静态文件服务。

## 🔗 相关文档

- [Vite 代理配置](https://vitejs.dev/config/server-options.html#server-proxy)
- [NATS WebSocket](https://docs.nats.io/running-a-nats-service/configuration/websocket)
- [项目设置指南](../CHAT_SETUP.md)

## 💡 提示

### VSCode 用户

推荐安装以下扩展：
- ESLint
- Prettier
- Tailwind CSS IntelliSense
- Error Lens

### 快速脚本

在 `package.json` 中可以添加便捷脚本：

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "dev:host": "vite --host",
    "dev:open": "vite --open"
  }
}
```

### 性能优化

开发模式下启用缓存：

```bash
# Vite 会自动缓存依赖
# 缓存位置: node_modules/.vite
```

清除缓存：

```bash
rm -rf node_modules/.vite
```

