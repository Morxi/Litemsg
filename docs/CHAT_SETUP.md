# NiteChat 聊天功能设置指南

## 功能概述

已完成以下功能：

### 后端（Go）

1. **频道管理**
   - 创建新频道 (POST `/api/channels`)
   - 获取频道列表 (GET `/api/channels`)
   - 默认频道：general, random, announcements

2. **消息管理**
   - 发送消息 (POST `/api/messages`)
   - 通过 NATS 实时分发消息
   - 消息格式包含：ID、频道、昵称、内容、时间戳

3. **NATS 集成**
   - NATS WebSocket 服务运行在端口 8223
   - 消息主题格式：`chat.{channel_name}`
   - 支持实时订阅和发布

### 前端（React + TypeScript）

1. **聊天界面**
   - 频道列表（左侧边栏）
   - 实时消息显示
   - 消息输入和发送
   - 自动滚动到最新消息

2. **频道管理**
   - 创建新频道按钮（+ 图标）
   - 频道切换
   - 频道描述显示

3. **用户功能**
   - 设置自定义昵称（首次打开时弹窗）
   - 昵称存储在 localStorage
   - 随时更改昵称
   - 无需认证

4. **实时通信**
   - 使用 nats.ws 直接连接到 NATS WebSocket (端口 8223)
   - 实时接收和发送消息
   - 连接状态显示

5. **统计信息**
   - 总消息数
   - 活跃用户数
   - 连接状态

## 运行指南

### 1. 启动后端

```bash
# 进入 nix 环境（如果使用 Nix）
nix-shell

# 运行应用
go run cmd/main.go serve
```

后端会：
- 启动 PocketBase 服务器（默认端口 8090）
- 启动嵌入式 NATS 服务器（端口 4222，WebSocket 端口 8223）
- 提供静态文件服务（frontend/dist）

### 2. 前端开发

如果需要开发模式：

```bash
cd frontend
pnpm install
pnpm run dev
```

如果需要构建生产版本：

```bash
cd frontend
pnpm run build
```

构建后的文件会输出到 `frontend/dist`，后端会自动提供这些静态文件。

## API 端点

### 频道相关

- **GET** `/api/channels` - 获取所有频道
- **POST** `/api/channels` - 创建新频道
  ```json
  {
    "name": "dev-team",
    "description": "Development team chat"
  }
  ```

### 消息相关

- **POST** `/api/messages` - 发送消息（也可通过 NATS WebSocket 直接发送）
  ```json
  {
    "channel": "general",
    "nickname": "Alice",
    "content": "Hello everyone!"
  }
  ```

### NATS 相关

- **GET** `/api/nats/status` - 获取 NATS 连接状态

## NATS WebSocket 使用

前端通过 NATS WebSocket 直接连接：

```javascript
// 连接到 NATS
const nc = await connect({ 
  servers: 'ws://localhost:8223',
  maxReconnectAttempts: -1,
});

// 订阅频道消息
const sub = nc.subscribe('chat.general');
for await (const msg of sub) {
  const message = JSON.parse(msg.data);
  console.log(message);
}

// 发送消息
const message = {
  id: crypto.randomUUID(),
  channel: 'general',
  nickname: 'Alice',
  content: 'Hello!',
  timestamp: new Date().toISOString()
};
nc.publish('chat.general', JSON.stringify(message));
```

### 配置 WebSocket 地址

在默认情况下，前端会根据当前页面的地址自动推导 NATS WebSocket 的主机名（端口默认为 `8223`）。如果 WebUI 和 NATS 不在同一主机，或需要通过反向代理/自定义端口访问，可以在 `frontend` 下创建 `.env` 文件并设置：

```bash
VITE_NATS_WS_URL=wss://nats.example.com/chat
# 或者仅覆盖端口
VITE_NATS_WS_PORT=30200
```

重新构建前端后，上述配置即可生效。

## 架构说明

```
┌─────────────┐          ┌──────────────┐          ┌─────────────┐
│   Browser   │          │  PocketBase  │          │    NATS     │
│  (React)    │          │    (Go)      │          │   Server    │
└──────┬──────┘          └──────┬───────┘          └──────┬──────┘
       │                        │                         │
       │  WebSocket (8223)      │                         │
       │◄───────────────────────┼─────────────────────────┤
       │                        │                         │
       │  HTTP API (8090)       │                         │
       │◄───────────────────────┤                         │
       │                        │                         │
       │                        │  Publish/Subscribe      │
       │                        │◄───────────────────────►│
       │                        │                         │
```

- 前端通过 NATS WebSocket 直接收发消息（实时通信）
- 前端通过 HTTP API 管理频道（REST API）
- 后端不需要处理 WebSocket 连接，完全由 NATS 处理

## 特性

✅ 无需用户认证
✅ 自定义昵称
✅ 实时消息
✅ 多频道支持
✅ 创建新频道
✅ 消息持久化（通过 NATS）
✅ 现代化 UI（深色主题）
✅ 响应式设计
✅ 自动重连
✅ 连接状态显示

## 后续改进建议

1. **消息历史**
   - 实现消息持久化到数据库
   - 加载历史消息

2. **用户功能**
   - 在线用户列表
   - 用户头像上传
   - 用户状态（在线/离线）

3. **频道功能**
   - 私密频道
   - 频道权限管理
   - 频道删除

4. **消息功能**
   - 消息编辑/删除
   - 消息回复
   - 文件上传
   - Emoji 支持
   - Markdown 支持

5. **通知**
   - 桌面通知
   - 未读消息计数
   - @提及功能

