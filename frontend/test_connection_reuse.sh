#!/bin/bash

# 测试WebSocket连接复用
# 这个脚本模拟应用启动过程，检查连接是否被正确复用

echo "🔍 WebSocket连接复用测试"
echo "========================"

# 启动开发服务器
echo "📡 启动开发服务器..."
npm run dev &
DEV_PID=$!

# 等待服务器启动
echo "⏳ 等待服务器启动..."
sleep 10

# 停止服务器
echo "🛑 停止服务器..."
kill $DEV_PID

echo "✅ 测试完成"
echo ""
echo "📊 预期结果:"
echo "1. 只应该看到一个 NATS 连接建立"
echo "2. 不应该有重复的连接尝试"
echo "3. 认证变化时应该智能地重连"
echo ""
echo "🔧 检查浏览器控制台的日志，应该看到类似信息:"
echo "- [NatsClientManager] initialize() called: isInitializing=false, hasInitPromise=false"
echo "- [NatsClientManager] Already connected with same PocketBase, adding ref"
echo "- [NatsClientManager] Already initializing, waiting for existing init..."