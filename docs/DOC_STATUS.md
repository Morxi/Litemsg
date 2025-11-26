# 文档有效性审计

> 状态说明：`✅ 当前` = 内容与现状一致；`⚠️ 需更新` = 局部过时，需要补充或修正；`❌ 过时` = 关键内容已失效或与代码不符。

| 文档 | 状态 | 备注 |
| --- | --- | --- |
| `ADMIN_BADGE_FIX.md` | ❌ 过时 | 仍在引用 `chat_messages` 集合和旧的消息获取逻辑，现有代码使用 `channel_messages` 并在 `internal/api/routes/messages.go` 中返回 pubkey。 |
| `API_DOCUMENTATION.md` | ❌ 过时 | `go:generate` 与 `swag init` 的指令已迁移到 `cmd/main.go`，实际使用 `swag init -g ./main.go -o ../docs --parseDependency --parseInternal`。 |
| `API_OVERLAP_AUDIT.md` | ✅ 当前 | 最新添加的重复 API 审计文档，与当前代码完全对齐。 |
| `auth-status.md` | ✅ 当前 | 描述的状态流与 `frontend/src/context/CryptoAuthContext.tsx` 现状一致。 |
| `AUTH_SYSTEM.md` | ✅ 当前 | 注册流程仍由后端生成 Ed25519 密钥对，描述与 `internal/auth/register.go` 保持一致。 |
| `CHANNEL_MANAGEMENT.md` | ❌ 过时 | 仍指向 `/api/messages` 旧端点，并引用 `chat_messages` 表；现已拆分为 `/api/channel-messages` 等。 |
| `CHANNEL_REFRESH_FIX.md` | ❌ 过时 | 文档描述的 `refreshChannels` 暴露 API 并未在 `useWebSocketClient.ts` 中实现。 |
| `CHAT_FEATURES.md` | ❌ 过时 | 架构描述停留在早期版本（直连 `chat.*` 主题、`POST /api/messages`），与现有联邦/持久化逻辑不符。 |
| `CHAT_SETUP.md` | ❌ 过时 | 安装/端点章节仍引用旧入口与 API (`go run cmd/main.go serve`, `POST /api/messages`)。 |
| `DEVELOPMENT.md` | ❌ 过时 | `go run cmd/main.go serve`/结构描述不再准确，实际入口在 `cmd/main.go` 且无需 `serve` 参数。 |
| `dm_chat_design.md` | ⚠️ 需更新 | 设计总体仍可参考，但字段值（例如 `type = "dm"`）与当前实现（`private_message`/`group`）不一致。 |
| `DURABLE_CONSUMER.md` | ❌ 过时 | 仍大量引用 `chat_messages`/`archive_config` 的旧 schema，与 `channel_messages` 与现有消费管线不符。 |
| `federation.md` | ✅ 当前 | 端点、DNS 配置以及 `RegisterFederationRoutes` 中的接口与代码匹配。 |
| `FILE_UPLOAD_FIX.md` | ❌ 过时 | 文档描述的 `/api/attachments/upload` 路由未在当前代码中实现，后端仅注册了 PocketBase 的 `OnRecordCreateRequest` 钩子。 |
| `MESSAGE_PERMISSIONS.md` | ❌ 过时 | 目前由 `auth.VerifySignature` 和 `auth.GetAuthNickname` 控制权限，不再依赖请求体中传入的 nickname。 |
| `QUICK_START_AUTH.md` | ⚠️ 需更新 | 认证说明仍有效，但运行指令（`go run cmd/main.go serve`）与入口参数存在偏差，需要调整示例命令。 |
| `QUICK_START.md` | ❌ 过时 | 通篇引用旧端点与项目结构（如 `internal/api/routes.go` 单文件），与当前模块化代码不符。 |
| `README.md` | ❌ 过时 | 仍假定根目录存在 `main.go`，未反映 `cmd/` 入口与当前模块结构。 |
| `REFACTORING_SUMMARY.md` | ⚠️ 需更新 | 大方向正确，但 `go:generate`、文件行数等细节与现状不符。 |
| `REGISTER_DIALOG_UPDATE.md` | ⚠️ 需更新 | 注册对话框目前由 `components/dashboard/AuthProvider.tsx` 管理，文档仍引用早期的 `DashboardLayout` 集成方案。 |
| `RETENTION_AND_ADMIN_FEATURES.md` | ⚠️ 需更新 | 功能仍存在，但 UI 位置与 API 现已迁移到 `CreateChannelDialog`/`frontend/src/lib/api.ts`，需更新引用路径。 |
| `SECURITY_ARCHITECTURE.md` | ❌ 过时 | 文档声称只在本地存储密钥，但当前 `saveKeys` 仍保存 `nickname`/`userId`/`is_admin` 等元数据。 |
| `SWAGGER_INTEGRATION.md` | ❌ 过时 | 仍使用 `swag init -g internal/api/routes/auth.go` 的旧指令，与 `cmd/main.go` 中配置不符。 |
| `TESTING_ADMIN_BADGE.md` | ❌ 过时 | 测试计划围绕 `chat_messages` 表，字段与现有 `channel_messages`/`persisted message` API 不一致。 |
| `TROUBLESHOOTING.md` | ❌ 过时 | 故障排除示例依赖 `POST /api/messages` 旧端点以及过时的部署模式。 |
| `UI_IMPROVEMENTS.md` | ⚠️ 需更新 | 功能仍存在，但实现已拆分到 `dashboard` 目录与 store，文档还引用 `Dashboard.tsx` 单文件方案。 |
| `USER_METADATA_CACHE.md` | ✅ 当前 | 描述的 `useUserMetadata` 实现、缓存策略与 `frontend/src/hooks/useUserMetadata.ts` 相符。 |
