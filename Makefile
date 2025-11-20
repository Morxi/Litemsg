.PHONY: swagger swagger-serve generate test build clean

# Default target
all: swagger build

# Generate Swagger documentation
swagger:
	@echo "Generating Swagger documentation..."
	@export PATH=$$PATH:$$HOME/go/bin && \
	swag init -g internal/api/routes/auth.go --output docs
	@echo "✓ Documentation generated in docs/"

# Install swag if not installed
install-swag:
	@echo "Installing swag..."
	@go install github.com/swaggo/swag/cmd/swag@latest
	@echo "✓ swag installed to $$HOME/go/bin"

# Generate all generated files
generate:
	@echo "Running go generate..."
	@go generate ./...
	@echo "✓ All generated files updated"

# Run tests
test:
	@echo "Running tests..."
	@go test ./...

# Build the application
build:
	@echo "Building NiteChat..."
	@go build -o litmsg cmd/main.go
	@echo "✓ Build complete: litmsg"

# Clean generated files and build artifacts
clean:
	@echo "Cleaning..."
	@rm -f litmsg
	@echo "✓ Clean complete"

# Run the application
run: swagger
	@echo "Starting NiteChat..."
	@go run cmd/main.go

# Development mode: watch for changes and regenerate docs
dev:
	@echo "Development mode with automatic doc generation..."
	@echo "Press Ctrl+C to stop"
	@while true; do \
		inotifywait -e modify,create,delete -r internal/api/routes/ internal/api/dto/ 2>/dev/null; \
		sleep 1; \
		$(MAKE) swagger; \
	done 2>/dev/null || echo "inotifywait not available, using manual regeneration"

# Help
help:
	@echo "Available targets:"
	@echo "  make swagger       - Generate Swagger documentation"
	@echo "  make install-swag  - Install swag tool"
	@echo "  make generate      - Run go generate for all packages"
	@echo "  make build         - Build the application"
	@echo "  make run           - Generate docs and run the application"
	@echo "  make test          - Run tests"
	@echo "  make clean         - Clean build artifacts"
	@echo "  make help          - Show this help message"
