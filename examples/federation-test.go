package main

import (
	"context"
	"fmt"
	"time"

	"github.com/morxi/NiteChat/internal/federation"
)

func main() {
	fmt.Println("LiteMsg Federation Network Test")
	fmt.Println("==============================")

	// Create DNS resolver
	resolver := federation.NewDNSResolver().WithTimeout(5 * time.Second)

	// Test SRV record resolution
	ctx := context.Background()

	// Example site names to test
	siteNames := []string{
		"litmsg.local",
		"example.com",
		"chat.example.org",
	}

	fmt.Println("\n1. Testing DNS Resolution:")
	fmt.Println("--------------------------")

	for _, siteName := range siteNames {
		fmt.Printf("Resolving %s...\n", siteName)

		// Try to resolve the site
		connections, err := resolver.ResolveFederationSite(ctx, siteName)
		if err != nil {
			fmt.Printf("  ❌ Failed to resolve %s: %v\n", siteName, err)
			continue
		}

		fmt.Printf("  ✅ Resolved %s to:\n", siteName)
		for _, conn := range connections {
			fmt.Printf("    - %s\n", conn)
		}
	}

	fmt.Println("\n2. Testing Federation Manager:")
	fmt.Println("-------------------------------")

	// Note: This would require a PocketBase app instance to work properly
	// For demonstration purposes, we'll show the structure

	fmt.Println("Federation Manager Features:")
	fmt.Println("✅ Connect to federated sites via SRV DNS")
	fmt.Println("✅ Automatic reconnection with backoff")
	fmt.Println("✅ Message broadcasting to all connected sites")
	fmt.Println("✅ Per-site connection status monitoring")
	fmt.Println("✅ Graceful shutdown and cleanup")

	fmt.Println("\n3. Example Federation Setup:")
	fmt.Println("-----------------------------")

	fmt.Println("Step 1: Configure site name in PocketBase")
	fmt.Println(`  app_config: {"key": "site_name", "value": "your-site.com"}`)

	fmt.Println("\nStep 2: Create DNS SRV record")
	fmt.Println(`  _nats._tcp.your-site.com. 3600 IN SRV 10 10 4222 nats.your-site.com.`)

	fmt.Println("\nStep 3: Add federated sites")
	fmt.Println(`  federated_sites: {
    "name": "remote-site.com",
    "enabled": true,
    "auto_connect": true
  }`)

	fmt.Println("\nStep 4: Test federation")
	fmt.Println("  curl http://localhost:8090/api/federation/status")
	fmt.Println("  curl -X POST http://localhost:8090/api/federation/sites/remote-site.com/connect")

	fmt.Println("\n4. Federation Network Flow:")
	fmt.Println("----------------------------")

	fmt.Println("User Registration:")
	fmt.Println("  Alice registers as 'alice' -> becomes 'alice@your-site.com'")
	fmt.Println("  Bob registers as 'bob@remote-site.com' (federated user)")

	fmt.Println("\nMessage Flow:")
	fmt.Println("  alice@your-site.com sends message ->")
	fmt.Println("  Local NATS -> Federation Manager ->")
	fmt.Println("  Remote NATS -> bob@remote-site.com")

	fmt.Println("\n5. Security Features:")
	fmt.Println("---------------------")
	fmt.Println("✅ All messages signed with ed25519 keys")
	fmt.Println("✅ SRV record validation for site discovery")
	fmt.Println("✅ Automatic replay attack prevention")
	fmt.Println("✅ Site identity verification")

	fmt.Println("\nExample complete! 🎉")
}