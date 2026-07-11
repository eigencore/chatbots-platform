// Package clientip resolves the client IP for rate limiting and audit trails.
//
// X-Forwarded-For is client-controlled and must only be honored when the
// service actually sits behind a trusted reverse proxy; otherwise any caller
// can spoof a fresh IP per request and reset per-IP rate-limit buckets or
// forge audit entries. Trust is off by default and enabled once at boot from
// TRUST_PROXY_HEADERS.
package clientip

import (
	"net"
	"net/http"
	"strings"
	"sync/atomic"
)

var trustProxyHeaders atomic.Bool

// SetTrustProxyHeaders configures header trust. Called once at startup.
func SetTrustProxyHeaders(trust bool) {
	trustProxyHeaders.Store(trust)
}

// FromRequest returns the client IP. With proxy trust enabled it uses the
// first hop of X-Forwarded-For; otherwise only the transport peer address.
func FromRequest(r *http.Request) string {
	if trustProxyHeaders.Load() {
		if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
			if comma := strings.Index(forwarded, ","); comma > 0 {
				forwarded = forwarded[:comma]
			}
			if ip := strings.TrimSpace(forwarded); ip != "" {
				return ip
			}
		}
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}
