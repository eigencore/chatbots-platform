// Package safehttp provides an HTTP client for fetching tenant-supplied URLs
// (KB documents, OCR sources). Tenants control these URLs, so the client must
// not be usable as an SSRF primitive against internal infrastructure: the
// dial hook rejects loopback, private, link-local (incl. the cloud metadata
// endpoint 169.254.169.254) and other non-public addresses AFTER DNS
// resolution, which also covers DNS-rebinding. Redirects re-enter the same
// transport, so every hop is re-checked.
package safehttp

import (
	"fmt"
	"net"
	"net/http"
	"syscall"
	"time"
)

// ExternalClient fetches tenant-supplied URLs; connects to public addresses only.
var ExternalClient = &http.Client{
	Timeout: 30 * time.Second,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return fmt.Errorf("too many redirects")
		}
		return nil
	},
	Transport: &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: (&net.Dialer{
			Timeout:   10 * time.Second,
			KeepAlive: 30 * time.Second,
			Control:   rejectNonPublic,
		}).DialContext,
		MaxIdleConns:        10,
		IdleConnTimeout:     60 * time.Second,
		TLSHandshakeTimeout: 10 * time.Second,
	},
}

func rejectNonPublic(network, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return fmt.Errorf("invalid dial address %q: %w", address, err)
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return fmt.Errorf("dial address %q is not an IP", address)
	}
	if !isPublicIP(ip) {
		return fmt.Errorf("dialing non-public address %s is not allowed", ip)
	}
	return nil
}

func isPublicIP(ip net.IP) bool {
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() ||
		ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return false
	}
	// IPv6 unique local addresses (fc00::/7) are not covered by IsPrivate.
	if v6 := ip.To16(); v6 != nil && ip.To4() == nil && (v6[0]&0xfe) == 0xfc {
		return false
	}
	return true
}
