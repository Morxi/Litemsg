// Package generate provides code generation commands for the NiteChat project.
// Run "go generate ./..." in the project root to regenerate all generated files.
//
// Usage:
//
//	go generate ./...          # Regenerate all generated files
//	go generate ./cmd          # Regenerate only main package files
//	go generate ./internal/api # Regenerate only API docs
package generate

// GenerateSwagger generates Swagger documentation for the API
// This directive tells the go generate command to run swag init
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/auth.go -o docs"
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/channels.go -o docs"
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/messages.go -o docs"
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/bots.go -o docs"
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/invitations.go -o docs"
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/members.go -o docs"
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/nats.go -o docs"
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/swagger.go -o docs"
//go:generate bash -c "export PATH=$PATH:$HOME/go/bin && swag init -g internal/api/routes/utils.go -o docs"
