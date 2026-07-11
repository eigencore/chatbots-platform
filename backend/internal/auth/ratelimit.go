package auth

import (
	"sync"
	"time"
)

// LoginLimiter applies a simple in-memory exponential backoff per email+IP
// pair: free failures up to a threshold, then blocks that grow with each
// further failure. Per-instance only — good enough as brute-force friction;
// a shared store can replace it without changing the call sites.
type LoginLimiter struct {
	mu      sync.Mutex
	entries map[string]*limiterEntry
	now     func() time.Time
}

type limiterEntry struct {
	failures     int
	blockedUntil time.Time
	lastFailure  time.Time
}

const (
	limiterFreeFailures = 3
	limiterBaseBlock    = 30 * time.Second
	limiterMaxBlock     = 15 * time.Minute
	limiterResetAfter   = time.Hour
)

func NewLoginLimiter() *LoginLimiter {
	return &LoginLimiter{entries: map[string]*limiterEntry{}, now: time.Now}
}

// Allow reports whether a login attempt may proceed and, when blocked, how
// long to wait.
func (l *LoginLimiter) Allow(email, ip string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()

	l.sweep()
	entry, ok := l.entries[email+"|"+ip]
	if !ok {
		return true, 0
	}
	if wait := entry.blockedUntil.Sub(l.now()); wait > 0 {
		return false, wait
	}
	return true, 0
}

// Fail records a failed attempt and extends the block once past the free
// threshold: 30s, 1m, 2m, ... capped at 15m.
func (l *LoginLimiter) Fail(email, ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()

	key := email + "|" + ip
	entry, ok := l.entries[key]
	if !ok {
		entry = &limiterEntry{}
		l.entries[key] = entry
	}
	entry.failures++
	entry.lastFailure = l.now()
	if entry.failures > limiterFreeFailures {
		block := limiterBaseBlock << (entry.failures - limiterFreeFailures - 1)
		if block > limiterMaxBlock || block <= 0 {
			block = limiterMaxBlock
		}
		entry.blockedUntil = l.now().Add(block)
	}
}

// Reset clears the counter after a successful login.
func (l *LoginLimiter) Reset(email, ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.entries, email+"|"+ip)
}

// sweep drops stale entries so the map cannot grow unbounded. Called with the
// lock held.
func (l *LoginLimiter) sweep() {
	cutoff := l.now().Add(-limiterResetAfter)
	for key, entry := range l.entries {
		if entry.lastFailure.Before(cutoff) && entry.blockedUntil.Before(l.now()) {
			delete(l.entries, key)
		}
	}
}
