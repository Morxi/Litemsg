# NiteChat API Documentation

This document describes how to generate and access the Swagger API documentation for NiteChat.

## Overview

NiteChat uses Swagger/OpenAPI 3.0 specification to document its REST API. The documentation is automatically generated from code annotations using the `swaggo` tool.

## Directory Structure

```
cmd/
└── main.go                # Main entry point with go:generate directive

internal/api/
├── dto/                    # Data Transfer Objects (request/response structs)
│   ├── auth.go
│   ├── channels.go
│   ├── messages.go
│   └── ...
├── routes/                 # API route handlers with Swagger annotations
│   ├── auth.go             # Authentication endpoints
│   ├── channels.go         # Channel management
│   ├── channel_messages.go # Channel message operations
│   ├── conversation_messages.go # Private message operations
│   ├── nats_kv.go          # NATS KV storage
│   ├── federation.go       # Federation features
│   └── ...
└── routes.go              # Main route registration

docs/
├── swagger.yaml           # Generated OpenAPI spec (YAML format)
├── swagger.json           # Generated OpenAPI spec (JSON format)
└── docs.go                # Generated Swagger docs for Go embed
```

## Generating API Documentation

### Prerequisites

Make sure you have `swag` installed:

```bash
go install github.com/swaggo/swag/cmd/swag@latest
```

Ensure `$GOPATH/bin` is in your PATH:

```bash
export PATH=$PATH:$HOME/go/bin
```

### Generate Documentation

From the project root directory, run:

```bash
# Regenerate all generated files (including Swagger docs)
go generate ./...

# Or specifically regenerate from main package
go generate ./cmd/...

# Or run the swag command directly
export PATH=$PATH:$HOME/go/bin && swag init -g ./cmd/main.go -o ../docs --parseDependency --parseInternal
```

This will regenerate:
- `docs/swagger.yaml`
- `docs/swagger.json`
- `docs/docs.go`

### How It Works

The `go:generate` directive is defined in:

1. **cmd/main.go**: Main entry point with go:generate directive
   ```go
   //go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g ./main.go -o ../docs --parseDependency --parseInternal"
   ```

2. **internal/api/routes.go**: Alternative go:generate directive (deprecated)
   ```go
   //go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g routes/auth.go --output ../../apis"
   ```

When you run `go generate`, it executes the `swag init` command which:
1. Scans the specified Go file (`main.go`) for Swagger annotations
2. Recursively scans all referenced packages with `--parseDependency`
3. Scans internal packages with `--parseInternal`
4. Generates OpenAPI specification files

## Accessing the Documentation

### Swagger UI

Once the application is running, you can access the interactive Swagger UI at:

**URL**: http://localhost:8090/swagger/

The Swagger UI provides:
- Interactive API documentation
- Ability to test endpoints directly from the browser
- Request/response examples
- Schema definitions

### Raw API Spec

You can also access the raw API specification files:

- **YAML format**: http://localhost:8090/swagger.yaml
- **JSON format**: http://localhost:8090/swagger.json

## Swagger Annotations

The API uses Swagger annotations to document endpoints. Here's an example:

```go
// @Summary Create a new channel
// @Description Create a new channel (admin only)
// @Tags channels
// @Accept json
// @Produce json
// @Security ApiKeyAuth
// @Param body body dto.CreateChannelRequest true "Channel details"
// @Success 200 {object} dto.ChannelResponse
// @Failure 400 {object} dto.ErrorResponse
// @Failure 401 {object} dto.ErrorResponse
// @Failure 403 {object} dto.ErrorResponse
// @Failure 500 {object} dto.ErrorResponse
// @Router /api/channels [post]
func CreateChannel(e *core.RequestEvent, natsManager *nats.Manager) error {
    // ... implementation
}
```

### Common Annotations

| Annotation | Description | Example |
|------------|-------------|---------|
| `@Summary` | Short endpoint description | `@summary Create a new channel` |
| `@Description` | Detailed description | `@description Create a new channel (admin only)` |
| `@Tags` | API grouping | `@tags channels` |
| `@Accept` | Content-Type accepted | `@accept json` |
| `@Produce` | Content-Type produced | `@produce json` |
| `@Param` | Request parameter | `@param body body dto.CreateChannelRequest true "Channel details"` |
| `@Success` | Success response | `@success 200 {object} dto.ChannelResponse` |
| `@Failure` | Error response | `@failure 400 {object} dto.ErrorResponse` |
| `@Router` | Route definition | `@router /api/channels [post]` |
| `@Security` | Security scheme | `@security ApiKeyAuth` |

## DTO Structure

Data Transfer Objects (DTOs) define the request and response schemas:

```go
type CreateChannelRequest struct {
    Name               string `json:"name" binding:"required,max=100" example:"general"`
    Description        string `json:"description" example:"General discussion channel"`
    PersistMessages    *bool  `json:"persist_messages" example:"true"`
    MaxAgeDays         *int   `json:"max_age_days" example:"7"`
    // ...
}
```

The `example` tags are used by Swagger to provide example values in the documentation.

## API Authentication

NiteChat uses custom ed25519 signature-based authentication. The following headers are required for authenticated endpoints:

- `X-Pubkey`: User's ed25519 public key
- `X-Signature`: Hex-encoded signature of the request
- `X-Timestamp`: Unix timestamp (used in signature)

Public endpoints (like `/api/users/{pubkey}`) do not require authentication.

## Continuous Integration

You can add documentation generation to your CI/CD pipeline:

```bash
#!/bin/bash
# generate-docs.sh

set -e

# Install swag if not already installed
if ! command -v swag &> /dev/null; then
    go install github.com/swaggo/swag/cmd/swag@latest
fi

# Generate documentation
echo "Generating API documentation..."
go generate ./internal/api/...

# Check if files changed (optional)
if ! git diff --quiet docs/; then
    echo "Documentation has been updated"
    git add docs/
    git commit -m "docs: update API documentation"
fi
```

## Troubleshooting

### "swag: command not found"

Make sure swag is installed and in your PATH:
```bash
go install github.com/swaggo/swag/cmd/swag@latest
export PATH=$PATH:$HOME/go/bin
```

### "no Go files in /path"

This is a warning from swag and can be safely ignored. It doesn't prevent documentation generation.

### "failed to find general API info"

Make sure your Swagger annotations are properly formatted and the `@title` and `@version` annotations are present.

## Resources

- [Swagger Documentation](https://swagger.io/docs/)
- [Swaggo GitHub](https://github.com/swaggo/swag)
- [OpenAPI 3.0 Specification](https://swagger.io/specification/)

## Example: Adding a New Endpoint

When adding a new API endpoint:

1. **Create DTO** (if needed):
   ```go
   // internal/api/dto/new_feature.go
   package dto

   type CreateFeatureRequest struct {
       Name string `json:"name" binding:"required" example:"My Feature"`
   }

   type FeatureResponse struct {
       ID   string `json:"id" example:"feat_123"`
       Name string `json:"name" example:"My Feature"`
   }
   ```

2. **Add route handler with annotations**:
   ```go
   // internal/api/routes/new_feature.go
   // @Summary Create a new feature
   // @Description Create a new feature for the authenticated user
   // @Tags features
   // @Accept json
   // @Produce json
   // @Security ApiKeyAuth
   // @Param body body dto.CreateFeatureRequest true "Feature details"
   // @Success 200 {object} dto.FeatureResponse
   // @Router /api/features [post]
   func CreateFeature(e *core.RequestEvent) error {
       // ... implementation
   }
   ```

3. **Regenerate documentation**:
   ```bash
   go generate ./cmd/...
   ```

4. **Access updated docs**:
   - Open http://localhost:8090/swagger/
   - See your new endpoint documented!
