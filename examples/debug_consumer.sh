#!/bin/bash

# Debug script for diagnosing guest message persistence issues

echo "=== NiteChat Consumer Diagnostics ==="
echo ""

# Check consumer status
echo "1. Consumer Status:"
curl -s http://localhost:8090/api/consumer/diagnostics | jq '.'
echo ""

# Check recent messages in database
echo "2. Recent messages in database (with guest detection):"
echo "   Checking chat_messages collection..."
echo ""

# This would need to be run through PocketBase admin or direct DB access
echo "   To check manually:"
echo "   - Open http://localhost:8090/_/"
echo "   - Go to Collections > chat_messages"
echo "   - Filter by channel and check if messages with empty 'pubkey' field exist"
echo ""

# Check JetStream streams
echo "3. JetStream Stream Status:"
echo "   (This requires NATS CLI tools)"
echo "   Run: nats stream ls"
echo "   Run: nats stream info CHAT_<CHANNEL_ID>"
echo ""

echo "=== Recommended Actions ==="
echo ""
echo "1. Check backend logs for consumer errors:"
echo "   Look for lines containing: [Consumer]"
echo ""
echo "2. Verify guest messages are in JetStream:"
echo "   curl -s http://localhost:8090/api/channels/<channel_name>/messages | jq '.[] | select(.pubkey == \"\" or .pubkey == null)'"
echo ""
echo "3. Verify guest messages are in database:"
echo "   Check if persisted messages include guest messages (empty pubkey)"
echo ""
echo "4. Restart backend to ensure all channels are subscribed:"
echo "   Press Ctrl+C and run: ./start.sh"
echo ""

