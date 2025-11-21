package federation

import (
	"context"
	"fmt"
	"net"
	"strings"
	"time"
)

// DNSResolver handles DNS lookups for federated services
type DNSResolver struct {
	timeout time.Duration
}

// NewDNSResolver creates a new DNS resolver with default timeout
func NewDNSResolver() *DNSResolver {
	return &DNSResolver{
		timeout: 5 * time.Second,
	}
}

// WithTimeout sets the DNS timeout
func (dr *DNSResolver) WithTimeout(timeout time.Duration) *DNSResolver {
	dr.timeout = timeout
	return dr
}

// LookupSRV resolves a SRV record for federation using Go's net package
// Format: _service._proto.name (e.g., _nats._tcp.litmsg.local)
func (dr *DNSResolver) LookupSRV(ctx context.Context, service, proto, name string) ([]string, error) {
	fullName := fmt.Sprintf("_%s._%s.%s", service, proto, name)

	// Use Go's built-in SRV lookup
	_, addrs, err := net.DefaultResolver.LookupSRV(ctx, service, proto, name)
	if err != nil {
		return nil, fmt.Errorf("SRV lookup failed for %s: %w", fullName, err)
	}

	if len(addrs) == 0 {
		return nil, fmt.Errorf("no SRV records found for %s", fullName)
	}

	// Convert SRV records to connection URLs
	var connections []string
	for _, addr := range addrs {
		connection := fmt.Sprintf("nats://%s:%d", strings.TrimRight(addr.Target, "."), addr.Port)
		connections = append(connections, connection)
	}

	return connections, nil
}

// ResolveNATSConnection resolves NATS connection URLs for a federated site
// It will try SRV records first, then fallback to standard DNS resolution
func (dr *DNSResolver) ResolveNATSConnection(ctx context.Context, siteName string) ([]string, error) {
	var connections []string

	// Try SRV record first
	srvConnections, err := dr.LookupSRV(ctx, "nats", "tcp", siteName)
	if err == nil && len(srvConnections) > 0 {
		return srvConnections, nil
	}

	// Fallback: try to resolve A record and use default port
	host := siteName
	if !strings.Contains(host, ".") {
		// If no dot, assume it's a local service and add domain
		host = siteName + ".local"
	}

	// Try to resolve as hostname
	ips, err := net.DefaultResolver.LookupHost(ctx, host)
	if err == nil && len(ips) > 0 {
		for _, ip := range ips {
			connection := fmt.Sprintf("nats://%s:4222", ip)
			connections = append(connections, connection)
		}
		return connections, nil
	}

	// Last resort: return the hostname directly
	return []string{fmt.Sprintf("nats://%s:4222", siteName)}, nil
}

// ResolveFederationSite resolves connection information for a federated site
func (dr *DNSResolver) ResolveFederationSite(ctx context.Context, siteName string) ([]string, error) {
	return dr.ResolveNATSConnection(ctx, siteName)
}