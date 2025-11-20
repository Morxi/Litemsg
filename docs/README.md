# LiteMsg

A lightweight messaging application written in Go.

## Getting Started

### Prerequisites

- Go 1.21 or higher

### Installation

```bash
go mod download
```

### Running

```bash
go run main.go
```

### Building

```bash
go build -o bin/litemsg main.go
```

## Project Structure

```
LiteMsg/
├── cmd/          # Application entrypoints
├── internal/     # Private application code
├── pkg/          # Public library code
├── api/          # API handlers and routes
├── config/       # Configuration files
├── main.go       # Main entry point
└── go.mod        # Go module definition
```

## License

MIT

