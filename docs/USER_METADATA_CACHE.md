# 用户元数据缓存系统

## 概述
实现了一个高效的用户元数据缓存系统，用于在消息列表中显示用户的管理员状态、头像等信息。

## 功能特性

### 1. 异步获取用户信息
- 当消息包含 `pubkey` 时，自动获取该用户的元数据
- 异步加载，不阻塞UI渲染
- 支持批量预取（prefetch）

### 2. 本地缓存机制
- 缓存用户元数据到内存中
- 缓存有效期：5分钟
- 避免重复请求同一用户的信息

### 3. 管理员标识显示
- 在消息列表中显示金色皇冠图标（👑）
- 管理员图标显示在用户昵称旁边
- 与验证徽章（绿色盾牌）同时显示

## 架构设计

### Frontend 组件

#### 1. `useUserMetadata` Hook

**位置：** `frontend/src/hooks/useUserMetadata.ts`

**功能：**
- 管理用户元数据缓存
- 提供异步获取用户信息的函数
- 防止重复请求（请求去重）

**接口：**
```typescript
interface UserMetadata {
  id: string;
  nickname: string;
  pubkey: string;
  is_admin: boolean;
  avatar?: string;
  created: string;
}

function useUserMetadata() {
  return {
    getUserMetadata: (pubkey: string) => Promise<UserMetadata | null>,
    prefetchUsers: (pubkeys: string[]) => void,
    clearCache: () => void,
    cache: Map<string, CacheEntry>
  };
}
```

**缓存策略：**
```typescript
interface CacheEntry {
  data: UserMetadata;
  timestamp: number;
}

const CACHE_DURATION = 5 * 60 * 1000; // 5分钟
```

**请求去重机制：**
- 使用 `fetchingRef` 跟踪正在进行的请求
- 避免对同一 pubkey 发起多个并发请求
- 等待中的请求会等待第一个请求完成并共享结果

#### 2. Dashboard 集成

**状态管理：**
```typescript
const [userMetadataMap, setUserMetadataMap] = useState<
  Map<string, { is_admin: boolean; avatar?: string }>
>(new Map());
```

**自动预取逻辑：**
```typescript
useEffect(() => {
  // 当消息加载时
  const currentMessages = messages.get(selectedChannel);
  
  // 提取所有 pubkeys
  const pubkeys = Array.from(
    new Set(
      currentMessages
        .map(msg => msg.pubkey)
        .filter(pubkey => !!pubkey)
    )
  );
  
  // 批量预取
  prefetchUsers(pubkeys);
  
  // 异步获取并缓存
  pubkeys.forEach(async (pubkey) => {
    const metadata = await getUserMetadata(pubkey);
    if (metadata) {
      setUserMetadataMap(prev => 
        new Map(prev).set(pubkey, {
          is_admin: metadata.is_admin,
          avatar: metadata.avatar,
        })
      );
    }
  });
}, [messages, selectedChannel]);
```

**消息显示：**
```typescript
currentMessages.map((message) => {
  const msgPubkey = message.pubkey;
  const userMeta = msgPubkey ? userMetadataMap.get(msgPubkey) : null;
  const isUserAdmin = userMeta?.is_admin || false;
  
  return (
    <div>
      <span>{message.nickname}</span>
      {isUserAdmin && (
        <Crown className="h-3 w-3 fill-yellow-500" />
      )}
      {msgPubkey && (
        <Shield className="h-3 w-3" />
      )}
    </div>
  );
})
```

### Backend API

#### GET `/api/users/{pubkey}`

**描述：** 根据公钥获取用户信息（公开端点，无需认证）

**请求参数：**
- `pubkey` (path): 用户的公钥（hex编码）

**响应示例：**
```json
{
  "id": "abc123",
  "nickname": "admin_user",
  "pubkey": "0a1b2c3d...",
  "is_admin": true,
  "avatar": "https://...",
  "created": "2024-01-01T00:00:00Z"
}
```

**错误响应：**
- `400` - Pubkey is required
- `404` - User not found

**实现：**
```go
se.Router.GET("/api/users/{pubkey}", func(e *core.RequestEvent) error {
  pubkey := e.Request.PathValue("pubkey")
  
  users, err := e.App.FindRecordsByFilter(
    "chat_users",
    "pubkey = {:pubkey}",
    "",
    1,
    0,
    map[string]interface{}{"pubkey": pubkey},
  )
  
  if err != nil || len(users) == 0 {
    return e.NotFoundError("User not found", err)
  }
  
  user := users[0]
  return e.JSON(http.StatusOK, map[string]interface{}{
    "id":       user.Id,
    "nickname": user.GetString("nickname"),
    "pubkey":   user.GetString("pubkey"),
    "is_admin": user.GetBool("is_admin"),
    "avatar":   user.GetString("avatar"),
    "created":  user.GetDateTime("created").Time(),
  })
})
```

## 用户界面

### 消息显示顺序

每条消息的用户标识按以下顺序显示：

```
[昵称] [👑管理员] [🛡️已验证]
```

**示例：**
1. **管理员 + 已验证用户：**
   ```
   admin_user 👑 🛡️
   ```

2. **普通已验证用户：**
   ```
   regular_user 🛡️
   ```

3. **游客用户：**
   ```
   guest_user
   ```

### 视觉样式

**皇冠图标（管理员）：**
- 图标：`<Crown />`
- 大小：`h-3 w-3`
- 颜色：`text-yellow-500`
- 填充：`fill-yellow-500`
- Tooltip：`"Administrator"`

**盾牌图标（已验证）：**
- 图标：`<Shield />`
- 大小：`h-3 w-3`
- 颜色：`text-green-500`
- Tooltip：`"Verified User"`

## 性能优化

### 1. 批量预取
```typescript
// 一次性预取所有可见消息的用户信息
prefetchUsers(pubkeys);
```

### 2. 请求去重
```typescript
// 防止多个组件同时请求同一用户
if (fetchingRef.current.has(pubkey)) {
  // 等待正在进行的请求
  return waitForOngoingFetch(pubkey);
}
```

### 3. 缓存有效期
```typescript
const CACHE_DURATION = 5 * 60 * 1000; // 5分钟

// 缓存过期后自动重新获取
if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
  return cached.data;
}
```

### 4. 异步加载
- 不阻塞消息渲染
- 元数据加载失败不影响消息显示
- 优雅降级（无元数据时只显示昵称）

## 数据流

```
消息加载
    ↓
提取 pubkeys
    ↓
检查缓存 ─────→ 命中 ─→ 返回缓存数据
    ↓ 未命中
检查是否正在请求
    ↓ 否
发起 API 请求 (/api/users/{pubkey})
    ↓
存入缓存
    ↓
更新 userMetadataMap
    ↓
触发重新渲染 ─→ 显示管理员图标
```

## 使用示例

### 在其他组件中使用

```typescript
import { useUserMetadata } from '@/hooks/useUserMetadata';

function MyComponent() {
  const { getUserMetadata } = useUserMetadata();
  
  const handleShowUserInfo = async (pubkey: string) => {
    const metadata = await getUserMetadata(pubkey);
    if (metadata) {
      console.log(`User: ${metadata.nickname}`);
      console.log(`Admin: ${metadata.is_admin}`);
    }
  };
  
  return <div>...</div>;
}
```

### 预取用户列表

```typescript
// 预取多个用户的信息
const { prefetchUsers } = useUserMetadata();

useEffect(() => {
  const pubkeys = channelMembers.map(m => m.pubkey);
  prefetchUsers(pubkeys);
}, [channelMembers]);
```

### 清除缓存

```typescript
const { clearCache } = useUserMetadata();

// 用户登出时清除缓存
const handleLogout = () => {
  clearCache();
  // ... 其他登出逻辑
};
```

## 测试场景

### 1. 基本显示测试
```
1. 管理员发送消息
2. 验证金色皇冠图标显示
3. 验证绿色盾牌图标显示
```

### 2. 缓存测试
```
1. 加载包含管理员消息的频道
2. 切换到另一个频道
3. 切换回原频道
4. 验证管理员图标立即显示（使用缓存）
```

### 3. 多用户测试
```
1. 频道包含10个不同用户的消息
2. 其中2个是管理员
3. 验证仅管理员消息显示皇冠图标
4. 验证只发起10个API请求（不重复）
```

### 4. 网络故障测试
```
1. 断开网络
2. 发送消息
3. 验证消息正常显示（无管理员图标）
4. 恢复网络
5. 刷新后验证管理员图标显示
```

## 已知限制

### 1. 实时更新
- 用户的 admin 状态变更需要等待缓存过期（5分钟）或手动刷新
- **解决方案：** 可以监听用户信息变更的 WebSocket 事件

### 2. 内存使用
- 每个用户的元数据占用约 1KB 内存
- 1000个用户约占用 1MB
- **解决方案：** 已经足够高效，暂不需要优化

### 3. 缓存同步
- 多标签页的缓存不共享
- **解决方案：** 可以使用 SharedWorker 或 BroadcastChannel

## 未来优化

### 1. 批量API
```typescript
// 一次请求获取多个用户信息
GET /api/users?pubkeys=key1,key2,key3

// 减少HTTP请求数量
```

### 2. WebSocket 推送
```typescript
// 监听用户状态变更
ws.on('user:updated', (data) => {
  updateCache(data.pubkey, data);
});
```

### 3. 持久化缓存
```typescript
// 使用 IndexedDB 持久化缓存
const cache = await openDB('user-metadata');
```

### 4. 预测性预取
```typescript
// 预测用户可能查看的频道，提前预取
prefetchChannelUsers(nextChannel);
```

## 总结

### ✅ 优势
1. **用户体验好**：管理员一目了然
2. **性能优秀**：缓存机制减少网络请求
3. **易于维护**：清晰的代码结构
4. **可扩展性强**：易于添加更多用户属性

### 🎯 关键特性
- 异步加载不阻塞UI
- 智能缓存减少请求
- 请求去重避免浪费
- 优雅降级保证可用性

---

**注意：** 此功能需要消息包含 `pubkey` 字段。游客用户的消息不会显示管理员图标。

