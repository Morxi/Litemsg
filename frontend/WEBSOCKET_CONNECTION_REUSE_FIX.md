# WebSocket连接复用修复

## 🔍 问题分析

### 原始问题
WebSocket连接没有被全局复用，导致以下问题：
1. **重复连接**: 多个组件同时尝试建立NATS连接
2. **资源浪费**: 每次初始化都创建新的WebSocket连接
3. **竞争条件**: `NatsInitializer` 和 `useGlobalNatsClient` 中的fallback逻辑产生竞争
4. **认证重复**: 认证变化时不必要的重连

### 错误日志
```
await in _doDial        connect    @    natsClient.ts:459
await in connect        connect    @    natsClientManager.ts:151
doInitialize    @    natsClientManager.ts:85
initialize    @    natsClientManager.ts:61
(anonymous)    @    useGlobalNatsClient.ts:71
(anonymous)    @    NatsInitializer.tsx:19
```

## 🔧 修复方案

### 1. 改进NatsClientManager初始化逻辑

#### 添加初始化状态跟踪
```typescript
class NatsClientManager {
    private isInitializing = false;
    private initPromise: Promise<void> | null = null;
    private initializerRef = 'none'; // 追踪初始化来源
}
```

#### 优化initialize方法
- **合并并发调用**: 使用`initPromise`合并同时的初始化请求
- **初始化来源优先级**: `NatsInitializer` > `useGlobalNatsClient` fallback
- **智能等待**: 如果正在初始化，等待完成而不是创建新连接

### 2. 优化NatsInitializer组件

#### 改进认证变化处理
```typescript
const handler = async () => {
    // 只在认证有效但NATS未连接时重连
    if (pb.authStore.isValid && !manager.isConnected()) {
        await manager.forceReconnect();
    } else {
        // 已连接或认证无效时跳过重连
    }
};
```

#### 避免立即触发
- 将`fireImmediately`设为`false`，避免组件挂载时立即触发

### 3. 优化useGlobalNatsClient Hook

#### 移除主动fallback初始化
- 不再主动从hook初始化连接
- 改为等待`NatsInitializer`完成
- 仅在NatsInitializer完全失败时才fallback

#### 延长等待时间
```typescript
// 等待更长时间让NatsInitializer完成
let attempts = 0;
const maxAttempts = 50; // 5秒总时间
while (attempts < maxAttempts && !manager.isConnected()) {
    await new Promise(resolve => setTimeout(resolve, 100));
    attempts++;
}
```

### 4. 添加调试支持

#### 连接状态查询
```typescript
getConnectionState(): {
    hasClient: boolean;
    hasConfig: boolean;
    isConnected: boolean;
    isInitializing: boolean;
    initializerRef: string;
    // ...
}
```

## 📊 修复效果

### 预期行为
1. **单一连接**: 应用启动时只建立一个NATS连接
2. **智能重连**: 认证变化时只在必要时重连
3. **避免竞争**: 不同组件的初始化请求被正确合并
4. **资源优化**: 减少WebSocket连接数量和重连频率

### 日志输出示例
```
[NatsClientManager] initialize() called: initializerRef=NatsInitializer, isInitializing=false
[NatsClientManager] Creating new client and connection (NatsInitializer)
[NatsClientManager] Already connected with same PocketBase (useGlobalNatsClient-fallback), adding ref
[NatsInitializer] NATS initialized
[useGlobalNatsClient] NatsInitializer completed successfully
```

## 🎯 关键改进

### 1. 连接复用机制
- ✅ 单例模式确保全局只有一个连接
- ✅ 引用计数管理连接生命周期
- ✅ 智能合并并发初始化请求

### 2. 认证变化处理
- ✅ 检查连接状态避免不必要重连
- ✅ 只在认证有效且连接断开时重连
- ✅ 防止认证变化时的重复连接

### 3. 组件协调
- ✅ NatsInitializer作为主初始化器
- ✅ useGlobalNatsClient等待而不竞争
- ✅ 清晰的初始化顺序和优先级

### 4. 错误处理
- ✅ 完善的fallback机制
- ✅ 详细的日志记录和调试信息
- ✅ 优雅的失败处理

## 🚀 使用方法

### 开发环境调试
在浏览器控制台中查看连接状态：
```javascript
// 查看NATS管理器状态
globalThis.natsManager.getConnectionState()

// 查看连接状态
globalThis.natsManager.isConnected()

// 查看引用计数
globalThis.natsManager.getRefCount()
```

### 生产环境监控
- 监控控制台日志确保只有一个连接建立
- 检查认证变化时的重连行为
- 验证多个组件挂载时无重复连接

## 📝 注意事项

1. **时序依赖**: 确保`NatsInitializer`在`useGlobalNatsClient`之前挂载
2. **认证状态**: 认证变化处理依赖于正确的认证状态检查
3. **错误恢复**: fallback机制确保即使NatsInitializer失败也能正常工作
4. **内存泄漏**: 正确的引用计数管理避免连接泄漏

通过这些修复，WebSocket连接现在能够正确地被全局复用，避免了重复连接和资源浪费。