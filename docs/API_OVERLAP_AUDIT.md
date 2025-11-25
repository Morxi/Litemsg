# API 重复与冗余调用审计

本说明记录了 LiteMsg 当前 API 层的重复实现、冗余调用以及可能的向后兼容风险，便于后续统一收敛。

## 已发现的 API 重复

| 功能 | 重复端点/文件 | 主要问题 |
| --- | --- | --- |
| 群组/频道成员管理 | `/api/groups/*` (`internal/api/routes/groups.go`) 与 `/api/users/{pubkey}/channels/*` (`internal/api/routes/user_channels.go`) 以及 `/api/channels/{id}/members` (`internal/api/routes/members.go`) | 三套入口都围绕 `channel_members`，行为与返回结构不一致（部分直接回传 PB 记录，部分展开用户信息），维护成本和客户端解析复杂度同时上升。 |
| 退群/退会话 | `LeaveConversation` (`internal/api/routes/conversations.go`) 与 `LeaveChannel`/`leaveConversation` (`internal/api/routes/user_channels.go`) | 两处逻辑均删除 `private_conversation_members`，且错误处理/日志不同，易出现状态分歧。 |
| 会话列表 | `/api/conversations` (`internal/api/routes/conversations.go`) 与 `/api/users/{pubkey}/channels` 中的会话部分 (`internal/api/routes/user_channels.go`) | 都枚举 `private_conversation_members` 并附加 TargetUser，若字段调整需要双重修改。 |
| 消息发送 | `/api/channel-messages` (`internal/api/routes/channel_messages.go`) 与 `/api/group-messages` (`internal/api/routes/messages.go`) | 验签、NATS 发布、持久化流程逐行重复，差异仅在权限判断，修复/扩展易遗漏。 |
| 会话消息操作 | `conversation_messages.go` 中的读取/发送/编辑/删除五个端点 | 每个方法都重复进行 `auth.GetAuthenticatedUser` + membership 查询，可以统一成 helper 以减少数据库命中。 |
| Groups 路由注册 | `internal/api/routes/groups.go` 定义了完整 API，但 `internal/api/routes.go` 未调用 `RegisterGroupRoutes` | 这套路由无法访问，属于“死代码”，同时其逻辑又与用户频道 API 重复。 |

## 冗余调用与性能浪费

- `GetUserChannels` 末尾执行两次相同的 `sort.Slice`（`internal/api/routes/user_channels.go` 第 345-354 行），可直接移除一次。
- `GetUserChannels` 为获取私聊对端名称再次枚举 membership + `FindRecordById`，导致 N+1 查询；`/api/conversations` 已有同样逻辑，应抽成公共 helper。
- `ListChannelMembers` (`internal/api/routes/members.go`) 在循环中多次查询 `chat_users`；可利用 PocketBase expand 或一次性 join，避免 per-member 查询。
- `conversation_messages.go` 各接口的 membership 校验重复执行 `FindFirstRecordByData`，可缓存一次查询结果并传入后续逻辑。

## 向后兼容性提示

1. `/api/channel-messages` 与 `/api/group-messages` 在客户端中通常被视为不同入口，即使后端重构也要保留现有路径和响应字段。
2. `/api/users/{pubkey}/channels` 同时承担“频道列表 + 会话列表”角色，在收敛到 `/api/conversations`/`/api/channels` 前需要提供兼容层或版本开关。
3. 如果恢复或移除 `/api/groups/*`，需要明确客户端迁移路线：例如将 `groupId` 操作重定向到 `/api/channels/{id}`，并在变更日志中强调字段映射。

## 推荐整治顺序

1. **注册检测**：确认是否需要重新启用 `RegisterGroupRoutes`。若确认停用，则删掉不可达代码并通知客户端只用用户频道 API。
2. **抽象公共 helper**：为 membership 与权限检查建立 `internal/api/routes/utils.go` 中的可复用函数，减少重复 DB 调用。
3. **端点合并**：以 `/api/users/{pubkey}/channels` 为入口，内部按类型（channel/conversation）路由，并为历史端点保留 shim 层，确保响应兼容。
4. **统一响应模型**：无论通过哪个端点获取成员/会话，都返回相同 DTO，降低前端兼容成本。
5. **文档与客户端同步**：在 docs/API_DOCUMENTATION.md 与 swagger 中记录废弃端点及替代方案，给出迁移时间表。

以上内容后续会持续更新；若新增重复逻辑，请同步补充此文档。
