package safehttp

import (
	"net"
	"strings"
	"testing"
)

func TestIsPublicIP(t *testing.T) {
	tests := []struct {
		ip     string
		public bool
	}{
		{"127.0.0.1", false},
		{"10.1.2.3", false},
		{"172.16.0.1", false},
		{"192.168.1.1", false},
		{"169.254.169.254", false}, // cloud metadata
		{"0.0.0.0", false},
		{"::1", false},
		{"fe80::1", false},
		{"fc00::1", false}, // IPv6 ULA
		{"fdff::1", false}, // IPv6 ULA upper range
		{"8.8.8.8", true},
		{"203.0.113.7", true},
		{"2607:f8b0::1", true},
	}
	for _, tt := range tests {
		t.Run(tt.ip, func(t *testing.T) {
			ip := net.ParseIP(tt.ip)
			if ip == nil {
				t.Fatalf("bad test IP %q", tt.ip)
			}
			if got := isPublicIP(ip); got != tt.public {
				t.Fatalf("isPublicIP(%s) = %v, want %v", tt.ip, got, tt.public)
			}
		})
	}
}

func TestExternalClientBlocksLoopback(t *testing.T) {
	_, err := ExternalClient.Get("http://127.0.0.1:1/")
	if err == nil || !strings.Contains(err.Error(), "not allowed") {
		t.Fatalf("expected non-public dial rejection, got %v", err)
	}
}
