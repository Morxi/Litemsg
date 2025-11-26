# LiteMsg

A lightweight messaging application written in Go with NATS and PocketBase.

## Getting Started

### Prerequisites

- Go 1.21 or higher
- Node.js 18+ (for frontend)
- pnpm (recommended) or npm

### Installation

```bash
# Backend dependencies
go mod download

# Frontend dependencies
cd frontend
pnpm install
cd ..
```

### Running

```bash
# Production mode (single command)
./start.sh

# Development mode (requires two terminals)
# Terminal 1: Backend
go run cmd/main.go serve

# Terminal 2: Frontend
cd frontend && pnpm run dev
```

### Building

```bash
# Frontend
cd frontend && pnpm run build

# Backend
go build -o bin/LiteMsg cmd/main.go
```

## WebSocket Implementation

LiteMsg uses the modern [coder/websocket](https://github.com/coder/websocket) library for high-performance WebSocket connections:

- **Backend WebSocket Manager**: Located in `internal/websocket/manager.go`
- **WebSocket Proxy**: Routes WebSocket connections through `/api/ws-trans`
- **NATS Integration**: WebSocket proxy forwards messages to/from NATS messaging system
- **Frontend Client**: Uses custom NATS proxy client in `frontend/src/lib/nats-proxy-client.ts`

### WebSocket Endpoints

- `ws://localhost:8090/api/ws-trans` - Main WebSocket proxy for real-time messaging
- `ws://localhost:8090/api/ws/code` - Code collaboration WebSocket (future feature)

### Testing WebSocket Functionality

The application includes built-in WebSocket monitoring:

```bash
# Check WebSocket proxy status
curl http://localhost:8090/api/ws-trans/status

# Check WebSocket health
curl http://localhost:8090/api/ws-trans/health
```

## Project Structure

```
LiteMsg/
├── cmd/                  # Application entrypoint
│   └── main.go
├── internal/             # Private application code
│   ├── api/             # API handlers and routes
│   ├── nats/            # NATS integration
│   ├── websocket/       # WebSocket management using coder/websocket
│   ├── auth/            # Authentication
│   └── session/         # Session management
├── frontend/             # React frontend
│   ├── src/
│   │   ├── lib/         # Utility libraries including NATS proxy client
│   └── package.json
├── docs/                 # Documentation
├── pb_data/             # PocketBase data
├── start.sh             # Startup script
└── go.mod               # Go module definition
```

## License

MIT

