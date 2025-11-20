# 文件上传功能修复

## 问题
- **错误**：`POST http://localhost:5173/api/attachments/upload 500 (Internal Server Error)`
- **原因**：
  1. 后端未按照 [PocketBase 文件处理规范](https://pocketbase.io/docs/files-handling/) 实现
  2. 前端上传请求缺少认证信息

## 修复内容

### 1. 后端修复（`internal/api/routes.go`）

#### 问题
```go
// ❌ 旧代码 - 手动处理文件上传，不符合PocketBase规范
file, header, err := e.Request.FormFile("file")
record.Set("file", form.File["file"][0].Filename) // 只设置文件名，不上传文件
```

#### 解决方案
根据 PocketBase 文档，使用 `e.BindBody(record)` 正确处理 multipart form 数据：

```go
// ✅ 新代码 - 使用PocketBase标准方法
record := core.NewRecord(collection)

// Load the multipart form data including files
// This properly handles file uploads according to PocketBase conventions
if err := e.BindBody(record); err != nil {
    return e.BadRequestError("Failed to parse form data", err)
}

// Save the record with uploaded files
if err := e.App.Save(record); err != nil {
    return e.InternalServerError("Failed to save attachment", err)
}
```

**关键改进：**
- ✅ 使用 `e.BindBody(record)` 自动处理文件上传
- ✅ PocketBase 自动管理文件存储（存储到 `pb_data/storage`）
- ✅ 自动生成随机文件名后缀（防止冲突）
- ✅ 添加认证检查：`auth.VerifySignature(e.App)(e)`

---

### 2. 前端修复

#### 2.1 添加认证 API (`frontend/src/lib/api.ts`)

```typescript
// 新增文件上传API函数
export async function uploadFile(file: File): Promise<any> {
  const formData = new FormData();
  formData.append('file', file);
  
  // Get authentication headers
  const timestamp = Date.now().toString();
  const publicKey = getPublicKey();
  const privateKey = getPrivateKey();
  
  if (!publicKey || !privateKey) {
    throw new Error('Not authenticated');
  }
  
  // Sign the request
  const message = `${timestamp}:/api/attachments/upload:POST`;
  const encoder = new TextEncoder();
  const messageBytes = encoder.encode(message);
  const privateKeyBytes = hexToBytes(privateKey);
  const signature = await ed25519.signAsync(messageBytes, privateKeyBytes.slice(0, 32));
  
  const response = await fetch('/api/attachments/upload', {
    method: 'POST',
    headers: {
      'X-Auth-Pubkey': publicKey,
      'X-Auth-Timestamp': timestamp,
      'X-Auth-Signature': bytesToHex(signature),
    },
    body: formData,
  });
  
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Upload failed: ${errorText}`);
  }
  
  return response.json();
}
```

**关键特性：**
- ✅ Ed25519 签名认证
- ✅ 时间戳防重放攻击
- ✅ 错误处理

#### 2.2 导出加密工具函数 (`frontend/src/lib/crypto.ts`)

```typescript
// 导出hex转换函数供API使用
export function bytesToHex(bytes: Uint8Array): string { ... }
export function hexToBytes(hex: string): Uint8Array { ... }
```

#### 2.3 更新Dashboard组件 (`frontend/src/pages/Dashboard.tsx`)

```typescript
// 使用新的认证上传API
const uploadFiles = async (files: File[]) => {
    if (!selectedChannel || !nickname || !isAuthenticated) return;

    for (const file of files) {
        const fileName = file.name;
        setUploadingFiles(prev => [...prev, fileName]);

        try {
            // Upload file with authentication
            await apiUploadFile(file);

            // Send message with attachment info
            const fileType = file.type.startsWith("image/") ? "Image" : "File";
            const fileSize = (file.size / 1024).toFixed(2);
            const message = `[${fileType}] ${fileName} (${fileSize} KB)`;
            
            await publishMessage(selectedChannel, nickname, message);
        } catch (err) {
            console.error("Error uploading file:", err);
            alert(`Failed to upload ${fileName}: ${err instanceof Error ? err.message : 'Unknown error'}`);
        } finally {
            setUploadingFiles(prev => prev.filter(f => f !== fileName));
        }
    }
};
```

**改进：**
- ✅ 使用 `apiUploadFile` 替代直接 fetch
- ✅ 检查 `isAuthenticated` 状态
- ✅ 添加错误提示

---

### 3. 权限控制

#### 前端限制
- ✅ 上传按钮仅对已认证用户可见
- ✅ 拖放功能仅对已认证用户启用
- ✅ 所有上传处理函数都检查 `isAuthenticated`

```typescript
// 上传按钮仅对认证用户显示
{isAuthenticated && (
    <>
        <input ref={fileInputRef} type="file" multiple onChange={handleFileSelect} className="hidden" />
        <Button onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-4 w-4" />
        </Button>
    </>
)}

// 拖放检查
const handleDragEnter = (e: React.DragEvent) => {
    if (!selectedChannel || !isAuthenticated) return;
    setIsDragging(true);
};

const handleDrop = async (e: React.DragEvent) => {
    if (!selectedChannel || !isAuthenticated) return;
    await uploadFiles(files);
};
```

#### 后端验证
```go
// 添加签名验证
if err := auth.VerifySignature(e.App)(e); err != nil {
    return err
}
```

---

## PocketBase 文件处理机制

根据 [PocketBase 文档](https://pocketbase.io/docs/files-handling/)：

### 文件存储
- 默认存储在 `pb_data/storage` 目录
- 文件名格式：`原文件名_随机10字符.扩展名`
- 例如：`test_52iwbgds7l.png`

### 文件访问URL
```
http://127.0.0.1:8090/api/files/COLLECTION_ID/RECORD_ID/FILENAME
```

### 缩略图支持
对于图片文件，可以生成缩略图：
```
?thumb=100x300  - 裁剪到100x300
?thumb=100x300t - 从顶部裁剪
?thumb=100x300f - 适配100x300（不裁剪）
?thumb=0x300    - 保持宽高比，高度300
```

### 受保护文件
可以标记文件字段为 "Protected"，需要短期文件令牌才能访问：
```javascript
const fileToken = await pb.files.getToken();
const url = pb.files.getURL(record, record.myPrivateFile, {'token': fileToken});
```

---

## 测试步骤

### 1. 启动应用
```bash
# 后端
cd D:\Projects\NiteChat
go run ./cmd/server

# 前端
cd frontend
npm run dev
```

### 2. 测试上传功能

#### 游客模式（应该无法上传）
1. 以游客身份进入聊天
2. 验证：
   - ❌ 上传按钮不可见
   - ❌ 拖放文件无效果

#### 已认证用户（应该可以上传）
1. 注册/登录账号
2. 选择频道
3. 点击上传按钮选择文件
4. 验证：
   - ✅ 文件成功上传
   - ✅ 频道中显示文件消息
   - ✅ 后端日志显示文件保存

5. 尝试拖放文件
6. 验证：
   - ✅ 拖放区域显示
   - ✅ 文件成功上传

### 3. 验证后端存储

```bash
# 检查文件存储目录
ls pb_data/storage/

# 应该看到以collection_id命名的子目录
# 例如：pb_data/storage/chat_attachments/RECORD_ID/filename_random.ext
```

### 4. 验证API响应

打开浏览器开发者工具 → Network：
```
POST /api/attachments/upload
Headers:
  X-Auth-Pubkey: ...
  X-Auth-Timestamp: ...
  X-Auth-Signature: ...

Response:
{
  "id": "...",
  "filename": "test_52iwbgds7l.png",
  "original_filename": "test.png",
  "size": 12345,
  "mime_type": "image/png",
  "created": "2024-11-19T..."
}
```

---

## 常见问题

### 问题 1: 500 Internal Server Error

**可能原因：**
1. 认证失败（签名不正确）
2. `chat_attachments` collection 不存在或缺少 `file` 字段

**解决方案：**
```bash
# 检查PocketBase日志
# 确保chat_attachments collection存在且有file字段

# 查看schema.go中的定义：
&core.FileField{
    Name:      "file",
    MaxSelect: 1,
    MaxSize:   52428800, // 50MB
},
```

### 问题 2: 认证失败

**检查清单：**
1. ☐ 用户已登录（不是游客）
2. ☐ localStorage 中有 `chat_private_key` 和 `chat_public_key`
3. ☐ 签名算法正确（Ed25519）
4. ☐ 时间戳格式正确

### 问题 3: 文件未保存

**检查：**
1. ☐ FormData 字段名为 `file`（与schema中的字段名匹配）
2. ☐ `e.BindBody(record)` 正确调用
3. ☐ `e.App.Save(record)` 成功执行

---

## 安全考虑

### ✅ 已实现
1. **认证验证**：所有上传请求需要 Ed25519 签名
2. **前端隐藏**：游客无法看到上传按钮
3. **后端拒绝**：未认证请求返回 401
4. **文件大小限制**：50MB（在 schema 中定义）

### 🔒 建议增强
1. **文件类型白名单**：限制允许的MIME类型
2. **病毒扫描**：集成 ClamAV 等
3. **速率限制**：防止上传滥用
4. **配额管理**：每用户存储限制

---

## 相关文档
- [PocketBase Files Handling](https://pocketbase.io/docs/files-handling/)
- `SECURITY_ARCHITECTURE.md` - 认证架构
- `AUTH_SYSTEM.md` - Ed25519签名系统

---

**修复完成时间：** 2024-11-19  
**版本：** v1.0.2

