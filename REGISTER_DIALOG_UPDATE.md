# 注册流程改为弹窗模式

## 更改概述

将注册/登录流程从独立页面改为弹出对话框，当用户没有登录时在主界面上方显示。

## 主要变更

### 1. 新增组件

#### `frontend/src/components/RegisterDialog.tsx`
- 新建的注册对话框组件
- 集成了三种登录方式：
  - **创建安全账户**：服务器生成 Ed25519 密钥对
  - **导入私钥**：支持手动输入或上传文件
  - **访客模式**：仅保存昵称，无加密功能

**特性**：
- 对话框无法关闭（`showCloseButton={false}`），强制用户选择一种登录方式
- 支持在"欢迎"和"导入私钥"两种模式之间切换
- 包含详细的安全提示和使用说明
- 导入私钥支持：
  - 手动输入十六进制字符串（64 或 128 个字符）
  - 上传 `.txt` 文件
  - 自动从私钥派生公钥
  - 通过 `/api/auth/me` 验证密钥并获取用户信息

### 2. 修改的组件

#### `frontend/src/components/DashboardLayout.tsx`
- 引入 `RegisterDialog` 组件
- 添加 `showRegisterDialog` 状态判断逻辑
- 当 `!isAuthenticated && !isGuest` 时自动显示注册对话框
- 移除了对 `/register` 路由的跳转
- 注册成功后调用 `refreshAuth()` 更新认证状态

#### `frontend/src/App.tsx`
- 移除了 `/register` 路由
- 移除了 `Register` 页面的导入
- 所有路由现在都在 `DashboardLayout` 下

#### `frontend/src/pages/Dashboard.tsx`
- 移除了重定向到 `/register` 的 `useEffect`
- 移除了未使用的导入（`getNickname`, `useNavigate`）
- 为用户信息区域添加了 null 检查（`{nickname && ...}`）
- 添加注释说明注册现在由 `DashboardLayout` 处理

#### `frontend/src/lib/crypto.ts`
- 新增 `derivePublicKey()` 函数
- 支持从私钥派生公钥（支持 32 字节和 64 字节私钥）
- 用于导入私钥功能

### 3. 删除的页面

- `frontend/src/pages/Register.tsx` 不再需要（功能已集成到 `RegisterDialog`）

## 用户体验改进

### 之前
1. 用户访问应用
2. 被重定向到 `/register` 独立页面
3. 注册/登录后返回主页面

### 现在
1. 用户访问应用，直接看到主界面（背景）
2. 在主界面上方弹出注册对话框（模态）
3. 完成注册/登录后对话框消失，直接进入可用状态

## 技术细节

### 注册对话框行为
- **不可关闭**：用户必须选择一种方式才能继续使用应用
- **响应式**：`onSuccess` 回调触发 `refreshAuth()` 更新全局认证状态
- **状态管理**：使用 `CryptoAuthContext` 管理认证状态

### 导入私钥流程
1. 用户输入私钥或上传文件
2. 验证私钥格式（十六进制，64 或 128 字符）
3. 从私钥派生公钥
4. 临时保存到 localStorage
5. 调用 `/api/auth/me` 验证身份
6. 成功后更新为真实的用户信息
7. 失败则清除临时数据并显示错误

### 安全提示
- 导入私钥时显示黄色警告框
- 提醒用户私钥将存储在浏览器本地存储
- 建议在受信任的设备上使用

## 测试建议

1. **首次访问**：清除 localStorage，访问应用应看到注册对话框
2. **创建账户**：填写昵称，点击"Create Secure Account"
3. **访客模式**：填写昵称，点击"Continue as Guest"
4. **导入私钥**：
   - 点击"Import Private Key"
   - 输入有效的私钥
   - 验证是否成功恢复账户
5. **持久化**：刷新页面，验证登录状态是否保持
6. **登出**：点击登出后应再次看到注册对话框

## 相关文件

- `frontend/src/components/RegisterDialog.tsx` - 新建
- `frontend/src/components/DashboardLayout.tsx` - 修改
- `frontend/src/App.tsx` - 修改
- `frontend/src/pages/Dashboard.tsx` - 修改
- `frontend/src/lib/crypto.ts` - 修改（新增 `derivePublicKey`）
- `frontend/src/pages/Register.tsx` - 可删除（已不再使用）

