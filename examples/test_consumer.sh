#!/bin/bash
# 测试Durable Consumer功能的示例脚本

BASE_URL="http://localhost:8090"

echo "=== LiteMsg Durable Consumer 测试 ==="
echo ""

# 1. 检查Consumer状态
echo "1. 检查Consumer状态..."
curl -s "${BASE_URL}/api/consumer/status" | jq .
echo ""
sleep 1

# 2. 发送测试消息
echo "2. 发送测试消息到general频道..."
for i in {1..5}; do
  curl -s -X POST "${BASE_URL}/api/messages" \
    -H "Content-Type: application/json" \
    -d "{
      \"channel\": \"general\",
      \"nickname\": \"TestUser${i}\",
      \"content\": \"这是测试消息 #${i}\"
    }" | jq -r '.id + " - " + .content'
  sleep 0.5
done
echo ""

# 3. 等待消息被消费和持久化
echo "3. 等待消息持久化..."
sleep 2

# 4. 查询持久化的消息
echo "4. 从数据库查询持久化的消息..."
curl -s "${BASE_URL}/api/messages/persisted?channel=general&limit=10" | jq '.[].nickname + ": " + .[].content' | head -5
echo ""

# 5. 查看归档统计
echo "5. 查看归档统计..."
curl -s "${BASE_URL}/api/messages/archive/stats" | jq .
echo ""

# 6. 对比NATS历史和数据库
echo "6. 从NATS JetStream查询消息历史..."
curl -s "${BASE_URL}/api/channels/general/messages?limit=5" | jq '.[].nickname + ": " + .[].content'
echo ""

echo "=== 测试完成 ==="
echo ""
echo "说明："
echo "- Consumer会自动将NATS消息持久化到PocketBase"
echo "- 可以通过 /api/messages/persisted 查询数据库中的消息"
echo "- 可以通过 /api/channels/{channel}/messages 查询NATS JetStream的消息"
echo "- 两者应该包含相同的消息内容"

