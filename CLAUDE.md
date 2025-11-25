# LiteMsg - 实时消息系统

LiteMsg 是一个基于 Go 后端和 React 前端的现代化实时消息系统，支持群聊、私聊、文件传输等功能。

## 🏗️ 系统架构

### 后端技术栈
- **Go 1.24**: 主要编程语言
- **PocketBase**: 数据库和 API 框架 (SQLite)
- **NATS**: 消息代理和实时通信
- **WebSocket**: 客户端实时连接
- **JetStream**: NATS 持久化存储
- **Ed25519**: 加密签名认证

### 前端技术栈
- **React 19**: 前端框架
- **TypeScript**: 类型安全
- **Vite**: 构建工具
- **Ant Design X**: UI 组件库
- **Tailwind CSS**: 样式框架
- **Zustand**: 状态管理
- **React Router**: 路由管理

## 📁 项目结构

```
litemsg/
├── cmd/                    # 应用入口点
│   └── main.go            # 主程序文件
├── internal/              # 内部包
│   ├── api/              # API 路由和处理
│   │   ├── middleware/   # 中间件
│   │   ├── routes/       # 具体路由实现
│   │   └── routes.go     # 路由注册
│   ├── auth/             # 认证相关
│   ├── bootstrap/        # 应用初始化
│   ├── nats/             # NATS 集成
│   │   ├── client.go     # NATS 客户端
│   │   ├── orchestrator.go # NATS 服务器管理
│   │   └── ...           # 其他 NATS 相关文件
│   ├── websocket/        # WebSocket 管理
│   │   └── manager.go    # WebSocket 连接管理
│   └── ...               # 其他内部包
├── frontend/              # React 前端
│   ├── src/
│   │   ├── components/   # React 组件
│   │   ├── pages/        # 页面组件
│   │   ├── lib/          # 工具库
│   │   └── ...           # 其他前端文件
│   ├── package.json      # 前端依赖
│   └── vite.config.ts    # Vite 配置
├── pb_data/              # PocketBase 数据
├── pb_migrations/        # 数据库迁移
├── package.json          # 测试脚本依赖
└── go.mod               # Go 模块依赖
```

## 🚀 快速开始

### 环境要求
- Go 1.24+
- Node.js 14+
- SQLite

### 启动后端
```bash
# 使用提供的启动脚本
./kill_pocketbase_rerun.sh

# 或直接运行
go run cmd/main.go
```

### 启动前端
```bash
cd frontend
npm install
npm run dev
```

## 🔧 核心功能模块

### 1. 消息系统
- **群聊消息**: 支持频道的实时消息传递
- **私聊消息**: 一对一私密对话
- **消息历史**: 基于 JetStream 的持久化存储
- **实时推送**: WebSocket + NATS 的实时通知

### 2. 用户认证
- **Ed25519 签名**: 基于公私钥的身份验证
- **用户注册**: 安全的用户创建流程
- **会话管理**: JWT token 认证

### 3. NATS 消息架构
- **多重连接**:
  - 内置 NATS 服务器 (端口 4222)
  - 外部 NATS 连接支持
  - WebSocket 代理 (端口 8080)
- **JetStream**: 消息持久化和流处理
- **用户主题**: 每用户独立的消息路由

### 4. WebSocket 管理
- **连接生命周期**: 自动连接管理和清理
- **主题映射**: 用户到 NATS 主题的映射
- **心跳机制**: 连接健康检查
- **消息转发**: NATS 到 WebSocket 的桥接

## 📡 API 端点

### 消息相关
- `POST /api/conversations/{id}/messages` - 发送私聊消息
- `GET /api/conversations/{id}/messages` - 获取私聊历史
- `POST /api/channels/{id}/messages` - 发送群聊消息

### 用户认证
- `POST /api/auth/register` - 用户注册
- `POST /api/auth/login` - 用户登录

### WebSocket 端点
- `ws://localhost:8080/ws` - WebSocket 连接

## 🔌 WebSocket 消息格式

### 连接认证
```javascript
// 通过查询参数或头部传递用户ID
ws://localhost:8080/ws?user_id=your_user_id
```

### 消息类型
- `sub` - 订阅主题
- `unsub` - 取消订阅
- `pub` - 发布消息
- `msg` - 接收消息
- `ping`/`pong` - 心跳检测

### 消息示例
```json
{
  "type": "msg",
  "subject": "chat.general",
  "data": "{\"content\":\"Hello World\"}",
  "timestamp": 1640995200
}
```

## 🛠️ 开发工具

### 测试脚本
```bash
# 快速性能测试
npm run test:quick

# 完整测试套件
npm run test:full

# 交互式测试
npm run test:interactive
```

### 代码生成
```bash
# 生成 API 文档
swag init

# 数据库迁移
pocketbase migrate
```

## 📊 监控和状态

### NATS 状态监控
- 连接状态检查
- 消息吞吐量统计
- JetStream 流监控

### WebSocket 连接监控
- 活跃连接数
- 用户主题映射
- 消息转发统计

## 🔐 安全特性

### 加密通信
- Ed25519 数字签名验证
- WebSocket secure 连接支持
- API 请求签名验证

### 访问控制
- 基于用户身份的频道访问控制
- 私聊消息权限验证
- 文件上传安全检查

## 🚨 故障排除

### 常见问题

1. **NATS 连接失败**
   ```bash
   # 检查端口占用
   lsof -i :4222

   # 重启服务
   ./kill_pocketbase_rerun.sh
   ```

2. **WebSocket 连接问题**
   - 确认用户 ID 传递正确
   - 检查防火墙设置
   - 验证 NATS 服务器状态

3. **消息不推送**
   - 确认用户有活跃 WebSocket 连接
   - 检查用户主题映射状态
   - 验证 NATS JetStream 配置

### 日志级别
- `[INFO]` - 一般信息
- `[WARN]` - 警告信息
- `[ERR]` - 错误信息
- `[DBG]` - 调试信息

## 📈 性能优化

### 消息缓存
- NATS JetStream 持久化
- 内存中的频繁消息缓存
- 分页加载历史消息

### 连接管理
- WebSocket 连接池
- 自动重连机制
- 心跳优化

## 🤝 贡献指南

### 代码规范
- Go: 遵循 `gofmt` 和 `golint` 规范
- TypeScript: 使用 ESLint 和 Prettier
- 提交信息: 遵循 Conventional Commits

### 开发流程
1. Fork 项目
2. 创建功能分支
3. 提交代码更改
4. 创建 Pull Request

## 📄 许可证

MIT License - 详见 [LICENSE](LICENSE) 文件

## 🙏 致谢

- [PocketBase](https://pocketbase.io/) - 后端框架
- [NATS](https://nats.io/) - 消息系统
- [React](https://reactjs.org/) - 前端框架
- [Ant Design](https://ant.design/) - UI 组件库