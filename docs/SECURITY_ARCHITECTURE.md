# 安全架构重构 - 本地存储优化

## 概述
本次重构优化了用户数据的存储策略，提高了安全性和数据一致性：
- **本地仅存储密钥**（私钥和公钥）
- **用户信息从后端API获取**（昵称、管理员状态、头像等）
- **减少本地存储的敏感数据**

## 架构变更

### 1. 本地存储 (localStorage)

#### 之前（❌）
```typescript
// 存储过多用户元数据
localStorage: {
  chat_private_key: "..."
  chat_public_key: "..."
  chat_nickname: "..."      // 冗余
  chat_user_id: "..."       // 冗余
  chat_is_admin: "..."      // 不安全
}
```

#### 现在（✅）
```typescript
// 仅存储加密密钥
localStorage: {
  chat_private_key: "..."   // 用于签名
  chat_public_key: "..."    // 用于验证
}

// 游客模式（可选）
localStorage: {
  chat_nickname: "..."      // 仅游客使用
}
```

### 2. 用户信息获取流程

#### 之前的流程
```
用户登录 → 保存所有信息到 localStorage → 从本地读取
问题：
- 信息可能过期
- admin状态可以被本地修改
- 多设备不同步
```

#### 新的流程
```
用户登录 → 保存密钥到 localStorage
    ↓
每次应用启动 → 调用 /api/auth/me
    ↓
后端验证签名 → 返回最新用户信息
    ↓
Context 保存到内存（非持久化）

优势：
✓ 信息始终最新
✓ admin状态由后端控制
✓ 多设备自动同步
✓ 更安全的权限控制
```

## 代码变更

### Frontend 变更

#### 1. `crypto.ts` - 简化存储函数

```typescript
// 旧版本
export function saveKeys(
  publicKey: string, 
  privateKey: string, 
  nickname: string,     // 移除
  userId: string,       // 移除
  isAdmin?: boolean     // 移除
)

// 新版本
export function saveKeys(publicKey: string, privateKey: string)

// 移除的函数
❌ getNickname()
❌ getUserId()
❌ getIsAdmin()

// 保留的函数
✓ getPrivateKey()
✓ getPublicKey()
✓ hasKeys()
✓ clearKeys()
```

#### 2. `CryptoAuthContext.tsx` - 从API获取用户信息

```typescript
interface CryptoAuthContextType {
  isAuthenticated: boolean;
  isGuest: boolean;
  isAdmin: boolean;      // 从API获取
  nickname: string | null; // 从API获取
  userId: string | null;   // 从API获取
  avatar: string | null;   // 新增：头像支持
  // ...
}

const loadAuth = async () => {
  if (hasKeys()) {
    // 调用后端API获取用户信息
    const userInfo = await getMe();
    setIsAdmin(userInfo.is_admin);
    setNickname(userInfo.nickname);
    setAvatar(userInfo.avatar);
    // ...
  }
}
```

#### 3. `RegisterDialog.tsx` - 简化注册逻辑

```typescript
// 注册
const response = await register(nickname);
saveKeys(response.public_key, response.private_key); // 仅保存密钥

// 导入密钥
const publicKey = await derivePublicKey(privateKey);
saveKeys(publicKey, privateKey); // 仅保存密钥
await getMe(); // 验证并获取用户信息
```

### Backend 变更

#### 1. `schema.go` - 添加头像字段

```go
// chat_users collection
chatUserCollection.Fields.Add(
    &core.TextField{Name: "nickname", Required: true},
    &core.TextField{Name: "pubkey", Required: true},
    &core.BoolField{Name: "is_admin"},
    &core.TextField{Name: "avatar"}, // 新增
    // ...
)
```

#### 2. `register.go` - 返回头像信息

```go
func GetUserInfo(e *core.RequestEvent) error {
    return e.JSON(http.StatusOK, map[string]interface{}{
        "id":       user.Id,
        "nickname": user.GetString("nickname"),
        "pubkey":   user.GetString("pubkey"),
        "is_admin": user.GetBool("is_admin"),
        "avatar":   user.GetString("avatar"), // 新增
        "created":  user.GetDateTime("created").Time(),
    })
}
```

## API 端点

### GET `/api/auth/me`
获取当前认证用户的信息

**请求头：**
```
X-Pubkey: <public_key>
X-Signature: <signature>
X-Timestamp: <timestamp>
```

**响应：**
```json
{
  "id": "abc123",
  "nickname": "user123",
  "pubkey": "abc...",
  "is_admin": false,
  "avatar": "https://...",
  "created": "2024-01-01T00:00:00Z"
}
```

## 安全性提升

### 1. 权限控制
- ✅ admin状态不能在本地修改
- ✅ 每次请求都验证签名
- ✅ 权限由后端实时控制

### 2. 数据一致性
- ✅ 用户信息始终从数据库获取最新数据
- ✅ 多设备登录自动同步
- ✅ 昵称、头像等变更即时生效

### 3. 最小化本地存储
- ✅ 仅存储必需的密钥
- ✅ 减少敏感信息泄露风险
- ✅ 清理时更彻底

## 迁移指南

### 对现有用户的影响

**自动迁移：**
1. 用户下次登录时，系统会检测到本地有密钥
2. 自动调用 `/api/auth/me` 获取最新用户信息
3. 旧的 localStorage 数据会被忽略（不会被清除，但不再使用）

**手动清理（可选）：**
```javascript
// 开发者可以在浏览器控制台运行
localStorage.removeItem('chat_nickname');
localStorage.removeItem('chat_user_id');
localStorage.removeItem('chat_is_admin');
```

### 数据库迁移

**添加 avatar 字段：**
- 现有数据库会自动添加 `avatar` 字段
- 旧用户的 avatar 字段为空字符串
- 不影响现有功能

## 头像系统

### 当前实现
```typescript
// 基于昵称生成颜色头像
const getAvatarColor = (name: string) => {
  const colors = ["bg-blue-500", "bg-green-500", ...];
  const index = name.split('').reduce(...) % colors.length;
  return colors[index];
}
```

### 未来扩展
- [ ] 支持用户上传自定义头像
- [ ] 支持 Gravatar 集成
- [ ] 支持头像 URL（已有数据库字段）
- [ ] 支持头像裁剪和压缩

## 性能考虑

### API 调用优化
```typescript
// 仅在应用启动时调用一次
useEffect(() => {
  loadAuth().finally(() => setIsLoading(false));
}, []); // 空依赖数组

// 多标签页同步
window.addEventListener('storage', handleStorageChange);
```

### 缓存策略
- 用户信息保存在 React Context（内存中）
- 不需要重复请求
- 刷新页面时重新获取（确保最新）

## 测试场景

### 1. 新用户注册
```
1. 输入昵称 → 注册
2. 检查 localStorage（仅密钥）
3. 验证 Context 有完整用户信息
```

### 2. 导入密钥
```
1. 导入私钥
2. 调用 /api/auth/me
3. 验证用户信息加载正确
```

### 3. 管理员权限
```
1. 在数据库设置 is_admin = true
2. 刷新页面
3. 验证金色皇冠图标显示
```

### 4. 多设备同步
```
1. 设备A：修改昵称
2. 设备B：刷新页面
3. 验证昵称自动更新
```

## 故障排除

### 问题：用户信息未加载
**原因：** API 调用失败
**解决：**
```typescript
// 检查浏览器控制台
// 如果看到 401/403 错误
clearKeys(); // 清除密钥
// 重新注册或导入密钥
```

### 问题：admin状态未显示
**检查：**
1. 数据库中 `is_admin` 字段是否为 `true`
2. `/api/auth/me` 响应是否包含 `is_admin: true`
3. 浏览器控制台是否有错误

### 问题：多标签页不同步
**原因：** localStorage 事件监听
**验证：**
```typescript
// 检查事件监听器
window.addEventListener('storage', ...);
```

## 总结

### ✅ 优势
1. **更安全**：敏感信息由后端控制
2. **更一致**：数据始终最新
3. **更简单**：减少本地存储逻辑
4. **可扩展**：支持更多用户属性（头像等）

### 🔧 后续优化
1. 添加用户信息缓存机制（避免频繁请求）
2. 实现头像上传功能
3. 添加用户个人资料编辑页面
4. 支持更多用户设置（主题、通知等）

---

**注意：** 此重构向后兼容，现有用户无需任何操作即可正常使用。

