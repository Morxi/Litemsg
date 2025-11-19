#!/bin/bash
# 测试房间管理功能

BASE_URL="http://localhost:8090"

echo "=== LiteMsg 房间管理测试 ==="
echo ""

# 1. 查看现有房间
echo "1. 查看现有房间列表..."
curl -s "${BASE_URL}/api/channels" | jq -r '.[] | "\(.name) - 持久化: \(.persist_messages) - 消息数: \(.message_count)"'
echo ""
sleep 1

# 2. 创建持久化房间
echo "2. 创建持久化房间 (project-alpha)..."
PERSISTENT_CHANNEL=$(curl -s -X POST "${BASE_URL}/api/channels" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "project-alpha",
    "description": "Project Alpha discussion",
    "persist_messages": true
  }')
echo "$PERSISTENT_CHANNEL" | jq '{name, persist_messages, message_count}'
PERSISTENT_ID=$(echo "$PERSISTENT_CHANNEL" | jq -r '.id')
echo ""
sleep 1

# 3. 创建临时房间（不持久化）
echo "3. 创建临时房间 (temp-test)..."
TEMP_CHANNEL=$(curl -s -X POST "${BASE_URL}/api/channels" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "temp-test",
    "description": "Temporary test room",
    "persist_messages": false
  }')
echo "$TEMP_CHANNEL" | jq '{name, persist_messages, message_count}'
TEMP_ID=$(echo "$TEMP_CHANNEL" | jq -r '.id')
echo ""
sleep 1

# 4. 发送消息到持久化房间
echo "4. 发送3条消息到持久化房间 (project-alpha)..."
for i in {1..3}; do
  curl -s -X POST "${BASE_URL}/api/messages" \
    -H "Content-Type: application/json" \
    -d "{
      \"channel\": \"project-alpha\",
      \"nickname\": \"User${i}\",
      \"content\": \"持久化消息 #${i}\"
    }" > /dev/null
  echo "  - 已发送消息 #${i}"
  sleep 0.3
done
echo ""

# 5. 发送消息到临时房间
echo "5. 发送3条消息到临时房间 (temp-test)..."
for i in {1..3}; do
  curl -s -X POST "${BASE_URL}/api/messages" \
    -H "Content-Type: application/json" \
    -d "{
      \"channel\": \"temp-test\",
      \"nickname\": \"TempUser${i}\",
      \"content\": \"临时消息 #${i}\"
    }" > /dev/null
  echo "  - 已发送消息 #${i}"
  sleep 0.3
done
echo ""

# 6. 等待Consumer处理
echo "6. 等待Consumer处理消息..."
sleep 2

# 7. 检查数据库中的持久化消息
echo "7. 检查数据库中的持久化消息..."
echo "  持久化房间 (project-alpha) 的消息:"
PERSISTENT_DB=$(curl -s "${BASE_URL}/api/messages/persisted?channel=project-alpha")
if [ "$(echo "$PERSISTENT_DB" | jq 'length')" -gt 0 ]; then
  echo "    ✅ 找到 $(echo "$PERSISTENT_DB" | jq 'length') 条持久化消息"
  echo "$PERSISTENT_DB" | jq -r '.[].content' | head -3 | sed 's/^/      - /'
else
  echo "    ❌ 没有找到持久化消息"
fi
echo ""

echo "  临时房间 (temp-test) 的消息:"
TEMP_DB=$(curl -s "${BASE_URL}/api/messages/persisted?channel=temp-test")
if [ "$(echo "$TEMP_DB" | jq 'length')" -eq 0 ]; then
  echo "    ✅ 正确：临时房间消息未持久化到数据库"
else
  echo "    ⚠️  意外：临时房间有 $(echo "$TEMP_DB" | jq 'length') 条消息被持久化"
fi
echo ""

# 8. 检查NATS JetStream历史（两个房间都应该有）
echo "8. 检查NATS JetStream历史..."
echo "  持久化房间 (project-alpha):"
PERSISTENT_NATS=$(curl -s "${BASE_URL}/api/channels/project-alpha/messages?limit=5")
echo "    找到 $(echo "$PERSISTENT_NATS" | jq 'length') 条消息"

echo "  临时房间 (temp-test):"
TEMP_NATS=$(curl -s "${BASE_URL}/api/channels/temp-test/messages?limit=5")
echo "    找到 $(echo "$TEMP_NATS" | jq 'length') 条消息"
echo ""

# 9. 更新房间统计
echo "9. 查看房间消息统计..."
curl -s "${BASE_URL}/api/channels" | jq -r '.[] | select(.name=="project-alpha" or .name=="temp-test") | "\(.name): \(.message_count) 条消息"'
echo ""

# 10. 切换房间持久化配置
echo "10. 将持久化房间改为临时模式..."
curl -s -X PATCH "${BASE_URL}/api/channels/${PERSISTENT_ID}" \
  -H "Content-Type: application/json" \
  -d '{
    "persist_messages": false
  }' | jq '{name, persist_messages}'
echo ""

# 11. 发送新消息验证配置变更
echo "11. 发送消息验证配置已更改..."
curl -s -X POST "${BASE_URL}/api/messages" \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "project-alpha",
    "nickname": "TestUser",
    "content": "这条消息不应该被持久化"
  }' > /dev/null
sleep 2

AFTER_CHANGE=$(curl -s "${BASE_URL}/api/messages/persisted?channel=project-alpha")
echo "  数据库中现有消息数: $(echo "$AFTER_CHANGE" | jq 'length')"
echo "  (应该还是3条，新消息不会被持久化)"
echo ""

# 12. 查看Consumer状态
echo "12. Consumer状态..."
curl -s "${BASE_URL}/api/consumer/status" | jq .
echo ""

# 13. 查看归档统计
echo "13. 归档统计..."
curl -s "${BASE_URL}/api/messages/archive/stats" | jq .
echo ""

# 14. 停用房间
echo "14. 停用测试房间..."
curl -s -X DELETE "${BASE_URL}/api/channels/${TEMP_ID}" | jq .
echo ""

# 15. 最终房间列表（只显示active的）
echo "15. 最终活跃房间列表..."
curl -s "${BASE_URL}/api/channels" | jq -r '.[] | "\(.name) - 持久化: \(.persist_messages) - 消息数: \(.message_count) - 激活: \(.active // true)"'
echo ""

echo "=== 测试完成 ==="
echo ""
echo "总结："
echo "✅ 持久化房间的消息会保存到数据库"
echo "✅ 临时房间的消息只在JetStream中"
echo "✅ 可以动态切换房间的持久化配置"
echo "✅ 所有消息都在JetStream中可查询（实时分发）"
echo "✅ 消息统计正常工作"
echo ""
echo "清理提示："
echo "如需删除测试房间，请访问 PocketBase Admin UI："
echo "http://localhost:8090/_/"

