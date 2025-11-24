# LiteMsg 登录与权限模型

本文档说明 LiteMsg 前端如何区分“游客”“已登录用户”以及“受信任/管理员”用户，并梳理每种状态对应的权限。了解这些状态能帮助排查诸如“已登录却提示 Guest 没有权限发送消息”之类的问题。

## 核心概念

| 名称 | 判断方式 | 主要来源 | 典型权限 |
| --- | --- | --- | --- |
| Guest（游客） | `hasKeys()` 为 `false`，但浏览器里存在 `chat_nickname`（用户只输入了昵称） | `frontend/src/context/CryptoAuthContext.tsx` 第 46~90 行 | 只能浏览公开频道，是否可发言/上传取决于频道 `allow_guest_messages / allow_guest_uploads` |
| Key Holder（本地有 ed25519 密钥但未被服务器识别） | `hasKeys()` 为 `true`，但调用 `/api/auth/me` 失败 | 同上，`loadAuth()` 会尝试自动调用 `registerHomeland` | 会被视为 Guest，因此访问需要签名认证的接口（比如发消息）会得到 “Guests are not allowed …” |
| Authenticated User（已登录用户） | `hasKeys()` 为 `true` 且 `/api/auth/me` 成功，`isAuthenticated=true` | `CryptoAuthContext` 成功获取 `getMe()` 返回的 `id/nickname/public_key/is_admin` | 可以向需要认证的频道发消息、创建频道等，权限受频道和后端策略控制 |
| Trusted/Admin（受信任/管理员） | `getMe()` 返回 `is_admin=true` 或后端在 DB 中标记的其它信任位 | `CryptoAuthContext` 将 `isAdmin` 写入上下文 | 拥有额外管理操作（删除频道、管理成员等），并且在很多地方默认忽略 `allow_guest_*` 限制 |

> **重点**：只要浏览器里有有效的 ed25519 密钥对，用户就不应该被当作 Guest；如果实际发生，请检查该密钥是否已经在当前服务器注册。

## 状态流转

1. **生成或导入密钥对**  
   - 注册对话框会调用 `saveKeys` 将 `publicKey/privateKey` 写入 `localStorage`。  
   - 随后 `CryptoAuthProvider` 的 `loadAuth()` 会检测到 `hasKeys()` 为真。

2. **与后端同步**  
   - `loadAuth()` 会请求 `/api/auth/me`（见 `frontend/src/lib/api.ts:96-142`，所有受保护的请求都会加 `X-Pubkey/X-Signature/X-Timestamp`）。  
   - 如果接口返回 “User not found”，代码会自动调用 `registerHomeland()` 尝试在当前 PocketBase 实例注册该公钥（`CryptoAuthContext.tsx:58-100`）。

3. **持久化状态**  
   - 一旦 `getMe()` 成功，`CryptoAuthContext` 会把 `isAuthenticated=true`、`isGuest=false`、`userId/isAdmin/avatar` 等更新到上下文。  
   - 所有依赖 `useCryptoAuth()` 的组件（例如 `Dashboard`）都会立刻获得新的权限。

4. **管理员 / 受信任用户**  
   - 后端 PocketBase 中的 `users` 集合包含 `is_admin` 字段；如果该字段在 DB 中被设为 `true`，前端 `isAdmin` 就会随之为真。  
   - 你也可以在服务端增加其它“信任”字段，并在 `getMe()` 的返回值里下发，再在 `CryptoAuthContext` 里扩展对应的布尔量。

## 常见问题排查

1. **拥有密钥却被判定为 Guest**  
   - 检查 `localStorage` 是否仍包含 `litechat_private_key/litechat_public_key`。  
   - 观察 `/api/auth/me` 是否返回 401/404。若是，说明后端尚未认识该公钥，需要重新注册或同步用户。

2. **需要“受信任”权限**  
   - 在 PocketBase 管理后台把用户的 `is_admin`（或其它字段）设为 `true`，然后在前端点击“刷新登录”或重载页面即可。  
   - 也可以通过 API 调用 `updateAvatar` 之类的操作，使 `CryptoAuthContext` 重新调用 `getMe()`。

3. **频道仍然阻止发言**  
   - 即便是已登录用户，若频道 `persist_messages=false` 并且后端策略限定也可能拒绝。  
   - 如果后台返回 “Guests are not allowed …”，优先确认 `useCryptoAuth()` 中 `isAuthenticated` 是否为真；若为真，则需要检查服务端的 RBAC/频道配置。

## 建议的可见提示

- UI 显示：在设置或头像菜单中显示 `isAuthenticated / isAdmin` 状态，方便用户确认。  
- 诊断按钮：提供“重新注册当前密钥”或“刷新认证”按钮，复用 `registerHomeland` 与 `refreshAuth` 逻辑。  
- 后端日志：若签名通过但仍被视为 Guest，应在服务器端记录用户公钥与权限判定过程，方便定位。

通过上述约定，任何“持有 ed25519 密钥对的用户”都能被准确划分到“已登录用户”而非 Guest；若数据库中额外设置了受信任或管理员标志，前端 `isAdmin` 也会同步更新，以体现更高的权限。这样即可避免误判并明确权限体系。 
