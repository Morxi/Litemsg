#!/bin/bash

# LiteMsg Performance Test Runner
# This script makes it easy to run performance tests

set -e

echo "🚀 LiteMsg Performance Test Runner"
echo "=================================="
echo ""

# Check if Node.js is installed
if ! command -v node &> /dev/null; then
    echo "❌ Node.js is not installed. Please install Node.js first."
    echo "Visit: https://nodejs.org/"
    exit 1
fi

# Check if dependencies are installed
if [ ! -d "node_modules" ] || [ ! -f "node_modules/node-fetch/package.json" ]; then
    echo "📦 Installing required dependencies..."
    npm install node-fetch
    echo "✅ Dependencies installed"
    echo ""
fi

# Test server connectivity
echo "🔍 Checking server connectivity..."
if ! curl -s --max-time 5 "http://localhost:8787/health" > /dev/null 2>&1; then
    echo "⚠️  Warning: Could not reach LiteMsg server at http://localhost:8787"
    echo "   Make sure your LiteMsg server is running before proceeding."
    echo ""
    read -p "Do you want to continue anyway? (y/N): " -n 1 -r
    echo ""
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo "❌ Test cancelled"
        exit 1
    fi
else
    echo "✅ Server is reachable"
fi

echo ""

# Select test type
echo "📊 Select test type:"
echo "1. Quick Test (1000 messages, basic metrics)"
echo "2. Full Performance Test (detailed analysis)"
echo "3. Custom Test (specify parameters)"
echo ""

read -p "Enter your choice (1-3): " -n 1 -r
echo ""

case $REPLY in
    1)
        echo "🚀 Running Quick Performance Test..."
        echo ""
        node quick-test.js
        ;;
    2)
        echo "🚀 Running Full Performance Test..."
        echo ""
        node test-script.js
        ;;
    3)
        echo "⚙️  Custom Test Configuration"
        echo ""

        read -p "Server URL (default: localhost:8787): " server_url
        server_url=${server_url:-localhost:8787}

        read -p "Message count (default: 1000): " msg_count
        msg_count=${msg_count:-1000}

        read -p "Channel name (default: Test): " channel_name
        channel_name=${channel_name:-Test}

        echo ""
        echo "🚀 Running Custom Test..."
        echo "Server: $server_url"
        echo "Messages: $msg_count"
        echo "Channel: $channel_name"
        echo ""

        WS_URL=ws://$server_url HTTP_URL=http://$server_url \
        MESSAGE_COUNT=$msg_count \
        CHANNEL_NAME=$channel_name \
        node quick-test.js
        ;;
    *)
        echo "❌ Invalid choice. Please select 1, 2, or 3."
        exit 1
        ;;
esac

echo ""
echo "🎉 Test completed!"
echo ""
echo "📋 To run tests again:"
echo "   ./run-test.sh"
echo ""
echo "📖 For more options, see: README-TEST.md"