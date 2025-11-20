# NiteChat 故障排除指南

## 创建频道失败问题

### 问题：`Failed to create channel: Error: Failed to create channel`

#### 可能的原因：

1. **频道名称已存在**
   - 每个频道名称必须是唯一的
   - 默认已存在的频道：`general`, `random`, `announcements`
   - 解决方法：使用不同的频道名称

2. **NATS 连接未建立**
   - 后端需要成功连接到 NATS 服务器
   - 检查方法：
     ```bash
     # 查看后端日志
     # 应该看到类似：Connected to NATS
     ```
   - 解决方法：确保 NATS 服务器正在运行（端口 4222 和 8223）

3. **后端 API 未响应**
   - 检查后端是否正在运行
   - 检查方法：
     ```bash
     curl http://localhost:8090/api/channels
     ```
   - 应该返回频道列表的 JSON

4. **CORS 问题**（仅在开发模式）
   - 如果前端运行在不同端口（如 5173），可能遇到 CORS 问题
   - 解决方法：确保前端和后端在同一端口，或使用生产构建

#### 诊断步骤：

1. **检查浏览器控制台**
   ```
   打开浏览器开发者工具 (F12)
   查看 Console 标签页
   尝试创建频道
   查看错误详情
   ```

2. **检查网络请求**
   ```
   打开浏览器开发者工具 (F12)
   切换到 Network 标签页
   尝试创建频道
   找到 POST /api/channels 请求
   查看请求和响应内容
   ```

3. **检查后端日志**
   ```bash
   # 查看后端输出
   # 应该显示请求日志和任何错误信息
   ```

4. **测试 API 端点**
   ```bash
   # 获取频道列表
   curl http://localhost:8090/api/channels
   
   # 创建新频道
   curl -X POST http://localhost:8090/api/channels \
     -H "Content-Type: application/json" \
     -d '{"name":"test-channel","description":"Test channel"}'
   ```

#### 已改进的功能：

✅ 现在会显示详细的错误信息
✅ 输入框支持按 Enter 键创建频道
✅ 输入时清除错误消息
✅ 更好的错误 UI 显示

### 示例错误消息：

- `Channel name is required` - 未输入频道名称
- `channel already exists` - 频道名称已被使用
- `Failed to create channel: Bad Request` - 请求格式错误
- `Failed to connect to NATS` - NATS 服务器未运行

## 其他常见问题

### WebSocket 连接失败

**症状：** 连接状态显示 "Offline" 或 "Disconnected"

**可能原因：**
1. NATS WebSocket 端口 (8223) 未开启
2. 防火墙阻止连接
3. NATS 服务器未启动

**解决方法：**
```bash
# 检查 NATS 是否在运行
netstat -ln | grep 8223

# 或使用 lsof
lsof -i :8223

# 检查后端日志，确认 NATS 服务器已启动
```

### 消息发送失败

**症状：** 点击发送按钮后消息没有出现

**可能原因：**
1. 未连接到 NATS
2. 未设置昵称
3. 未订阅当前频道

**解决方法：**
1. 检查右上角连接状态是否为 "Online"
2. 确保已设置昵称
3. 刷新页面重新连接
4. 检查浏览器控制台是否有错误

### 看不到其他用户的消息

**可能原因：**
1. 订阅未成功
2. NATS 消息路由问题
3. 消息格式不正确

**解决方法：**
```bash
# 使用 NATS CLI 测试
nats sub "chat.>"

# 在另一个终端发布消息
nats pub chat.general '{"id":"test","channel":"general","nickname":"Test","content":"Hello","timestamp":"2024-01-01T00:00:00Z"}'
```

## 调试技巧

### 1. 启用详细日志

在浏览器控制台运行：
```javascript
// 查看所有接收到的消息
localStorage.setItem('debug', 'nats:*');
```

### 2. 检查频道订阅状态

在浏览器控制台运行：
```javascript
// 查看当前订阅的频道
console.log(window.natsClient);
```

### 3. 手动测试 NATS 连接

```bash
# 使用 NATS CLI 连接
nats context save local --server ws://localhost:8223
nats pub chat.general "test message"
nats sub "chat.>"
```

### 4. 重置应用状态

```javascript
// 在浏览器控制台运行
localStorage.clear();
location.reload();
```

## 性能优化

### 消息过多导致卡顿

**解决方法：**
- 实现消息分页
- 限制显示的消息数量（如最近 100 条）
- 使用虚拟滚动

### 频道过多

**解决方法：**
- 实现频道分类
- 添加搜索功能
- 收藏常用频道

## 获取帮助

如果以上方法都不能解决问题：

1. 查看完整的错误堆栈
2. 检查 GitHub Issues
3. 提供详细的错误日志和复现步骤

### 有用的调试信息：

- 浏览器类型和版本
- 操作系统
- Node.js 版本
- Go 版本
- 完整的错误消息
- 后端日志输出
- 浏览器控制台日志

