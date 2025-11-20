#!/bin/bash

echo "🚀 Starting NiteChat..."

# Build frontend if needed
if [ ! -d "frontend/dist" ] || [ "frontend/src" -nt "frontend/dist" ]; then
    echo "📦 Building frontend..."
    cd frontend
    pnpm install
    pnpm run build
    cd ..
fi

echo "✅ Frontend ready"
echo "🔧 Starting backend..."
echo ""
echo "📡 Services:"
echo "   - PocketBase Admin: http://localhost:8090/_/"
echo "   - Chat App: http://localhost:8090"
echo "   - NATS WebSocket: ws://localhost:8223"
echo "   - NATS Server: nats://localhost:4222"
echo ""
echo "Press Ctrl+C to stop"
echo ""

# Run the application
go run cmd/main.go serve

