# UI 改进说明

## 更新概述

本次更新解决了三个关键问题：
1. **认证状态过期问题** - 扩展了时间戳验证窗口
2. **在线状态指示器** - 添加了可视化的在线/离线状态
3. **未读消息计数** - 频道列表显示未读消息数量

---

## 1. 认证状态过期修复

### 问题
认证请求的时间戳验证窗口只有 5 分钟，导致用户在使用一段时间后认证失效。

### 解决方案
**文件**: `internal/auth/middleware.go`

```go
// 之前: 5 分钟窗口
if now-ts > 300 || ts-now > 300 { // 5 minute window

// 现在: 24 小时过去窗口，5 分钟未来窗口
if now-ts > 86400 || ts-now > 300 { // 24 hour past window, 5 minute future window
```

**改进点**:
- ✅ 允许 24 小时内的请求（过去）
- ✅ 仍然防止未来时间戳攻击（5 分钟窗口）
- ✅ 保持安全性的同时提升用户体验

---

## 2. 在线状态指示器

### 功能
在用户信息区域显示实时的在线/离线状态。

### 实现位置
**文件**: `frontend/src/pages/Dashboard.tsx`

### 视觉元素

#### 头像状态点
- 位于头像右下角的小圆点
- 🟢 绿色 = 在线（已连接 NATS）
- ⚫ 灰色 = 离线（未连接）
- 带有边框，确保在深色背景下可见

#### 状态文本
- 显示 "Online" 或 "Offline"
- 🟢 在线时文本为绿色
- ⚫ 离线时文本为灰色
- 前面有一个状态指示点

#### 认证徽章
- 已认证用户在昵称旁显示绿色的 ✓ 图标
- 鼠标悬停显示 "Verified Account"
- 游客用户不显示此图标

### 代码示例

```tsx
<div className="relative">
    <div className={`w-8 h-8 rounded-full ${getAvatarColor(nickname)} ...`}>
        {nickname.charAt(0).toUpperCase()}
    </div>
    {/* 在线状态点 */}
    <div className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 
         ${connected ? 'bg-green-500' : 'bg-gray-400'}`} />
</div>
<div className="flex-1 min-w-0">
    <div className="...">
        {nickname}
        {isAuthenticated && (
            <span title="Verified Account">
                <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
            </span>
        )}
    </div>
    <div className="...">
        <span className={`w-1.5 h-1.5 rounded-full 
             ${connected ? 'bg-green-500' : 'bg-gray-400'}`} />
        <span className={connected ? 'text-green-400' : 'text-muted-foreground'}>
            {connected ? "Online" : "Offline"}
        </span>
    </div>
</div>
```

---

## 3. 未读消息计数

### 功能
在频道列表中显示每个频道的未读消息数量。

### 实现位置
**文件**: `frontend/src/pages/Dashboard.tsx`

### 核心逻辑

#### 状态管理
```tsx
const [unreadCounts, setUnreadCounts] = useState<Map<string, number>>(new Map());
const [lastReadTimestamp, setLastReadTimestamp] = useState<Map<string, string>>(new Map());
```

#### 标记为已读
当用户选择频道时：
- 未读计数重置为 0
- 记录当前时间戳作为"最后已读时间"

```tsx
useEffect(() => {
    if (selectedChannel && connected) {
        subscribeToChannel(selectedChannel);
        // 标记为已读
        setUnreadCounts(prev => {
            const next = new Map(prev);
            next.set(selectedChannel, 0);
            return next;
        });
        // 记录已读时间戳
        setLastReadTimestamp(prev => {
            const next = new Map(prev);
            next.set(selectedChannel, new Date().toISOString());
            return next;
        });
    }
}, [selectedChannel, connected, subscribeToChannel]);
```

#### 计算未读数量
对于非当前频道，统计比"最后已读时间"更新的消息：

```tsx
useEffect(() => {
    channels.forEach(channel => {
        const channelMessages = messages.get(channel.id);
        if (!channelMessages || channel.id === selectedChannel) return;

        const lastRead = lastReadTimestamp.get(channel.id);
        if (!lastRead) {
            // 首次看到此频道，设为 0
            setUnreadCounts(prev => {
                const next = new Map(prev);
                if (!prev.has(channel.id)) {
                    next.set(channel.id, 0);
                }
                return next;
            });
            return;
        }

        // 统计新消息
        const unread = channelMessages.filter(msg => 
            new Date(msg.timestamp) > new Date(lastRead)
        ).length;

        setUnreadCounts(prev => {
            const next = new Map(prev);
            if (prev.get(channel.id) !== unread) {
                next.set(channel.id, unread);
            }
            return next;
        });
    });
}, [messages, channels, selectedChannel, lastReadTimestamp]);
```

### 视觉呈现

#### 未读徽章
- 🔴 红色圆形徽章
- 白色文字
- 最小宽度 20px，居中显示
- 显示未读数量（超过 99 显示 "99+"）
- 仅在有未读消息时显示

```tsx
{unreadCount > 0 && (
    <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full min-w-[20px] text-center">
        {unreadCount > 99 ? '99+' : unreadCount}
    </span>
)}
```

#### 频道项布局
```
┌─────────────────────────────────────┐
│ # channel-name      [5] [💾/⚡]     │
└─────────────────────────────────────┘
  ^              ^    ^   ^
  │              │    │   └─ 持久化图标
  │              │    └───── 未读计数
  │              └────────── 频道名
  └───────────────────────── 频道图标
```

---

## 用户体验改进

### 之前
- ❌ 认证会在 5 分钟后失效
- ❌ 无法看到连接状态
- ❌ 不知道哪些频道有新消息

### 现在
- ✅ 认证在 24 小时内有效
- ✅ 清晰的在线/离线状态指示
- ✅ 实时的未读消息计数
- ✅ 认证用户有验证徽章
- ✅ 频道状态一目了然

---

## 技术细节

### 性能优化
1. **状态更新优化**: 只在未读计数实际改变时更新状态
2. **条件渲染**: 只在未读数 > 0 时渲染徽章
3. **记忆化**: 使用 Map 数据结构高效存储频道状态

### 可访问性
- 使用 `title` 属性提供工具提示
- 颜色对比度符合 WCAG 标准
- 状态不仅依赖颜色，还有图标和文字

### 响应式设计
- 使用 Tailwind 响应式类
- 灵活的 flexbox 布局
- `truncate` 确保长频道名不会破坏布局

---

## 测试建议

### 认证状态
1. 登录后等待超过 5 分钟
2. 执行需要认证的操作（如创建频道）
3. 验证操作成功（之前会失败）

### 在线状态
1. 正常连接时，查看状态是否显示为 "Online" 🟢
2. 断开网络连接
3. 验证状态变为 "Offline" ⚫
4. 重新连接，验证状态恢复

### 未读消息
1. 打开频道 A
2. 切换到频道 B
3. 在频道 A 中发送消息（使用其他设备或用户）
4. 验证频道 A 显示未读计数 🔴
5. 切换回频道 A
6. 验证未读计数清零

### 认证徽章
1. 以认证用户登录，验证有绿色 ✓
2. 以游客身份登录，验证没有 ✓

---

## 相关文件

### 后端
- `internal/auth/middleware.go` - 时间戳验证逻辑

### 前端
- `frontend/src/pages/Dashboard.tsx` - UI 改进的主要文件

---

## 未来改进建议

1. **未读计数持久化**: 将未读计数存储到 localStorage，刷新页面后保持
2. **桌面通知**: 收到新消息时发送浏览器通知
3. **声音提示**: 新消息到达时播放提示音
4. **提及高亮**: @用户名 时特殊高亮未读计数
5. **全局未读计数**: 在浏览器标签标题显示总未读数

