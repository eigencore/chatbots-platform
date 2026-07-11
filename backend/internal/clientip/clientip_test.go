package clientip

import (
	"net/http/httptest"
	"testing"
)

func TestFromRequest(t *testing.T) {
	tests := []struct {
		name       string
		trustProxy bool
		forwarded  string
		remoteAddr string
		want       string
	}{
		{"untrusted ignores forwarded header", false, "6.6.6.6", "10.0.0.9:4123", "10.0.0.9"},
		{"untrusted no header", false, "", "10.0.0.9:4123", "10.0.0.9"},
		{"trusted uses first hop", true, "203.0.113.7, 70.41.3.18", "10.0.0.9:4123", "203.0.113.7"},
		{"trusted single value", true, "203.0.113.7", "10.0.0.9:4123", "203.0.113.7"},
		{"trusted empty header falls back", true, "", "10.0.0.9:4123", "10.0.0.9"},
		{"trusted blank header falls back", true, "   ", "10.0.0.9:4123", "10.0.0.9"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			SetTrustProxyHeaders(tt.trustProxy)
			defer SetTrustProxyHeaders(false)

			r := httptest.NewRequest("POST", "/", nil)
			r.RemoteAddr = tt.remoteAddr
			if tt.forwarded != "" {
				r.Header.Set("X-Forwarded-For", tt.forwarded)
			}
			if got := FromRequest(r); got != tt.want {
				t.Fatalf("FromRequest() = %q, want %q", got, tt.want)
			}
		})
	}
}
