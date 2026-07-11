package auth

import (
	"testing"
	"time"
)

func TestLoginLimiter(t *testing.T) {
	now := time.Now()
	limiter := NewLoginLimiter()
	limiter.now = func() time.Time { return now }

	t.Run("free failures then block", func(t *testing.T) {
		for i := 0; i < limiterFreeFailures; i++ {
			if ok, _ := limiter.Allow("a@x.com", "1.1.1.1"); !ok {
				t.Fatalf("attempt %d should be allowed", i+1)
			}
			limiter.Fail("a@x.com", "1.1.1.1")
		}
		limiter.Fail("a@x.com", "1.1.1.1")
		ok, wait := limiter.Allow("a@x.com", "1.1.1.1")
		if ok {
			t.Fatal("should be blocked after exceeding free failures")
		}
		if wait <= 0 || wait > limiterBaseBlock {
			t.Fatalf("wait = %v, want (0, %v]", wait, limiterBaseBlock)
		}
	})

	t.Run("other identities unaffected", func(t *testing.T) {
		if ok, _ := limiter.Allow("a@x.com", "2.2.2.2"); !ok {
			t.Fatal("same email from another IP should be allowed")
		}
		if ok, _ := limiter.Allow("b@x.com", "1.1.1.1"); !ok {
			t.Fatal("another email from same IP should be allowed")
		}
	})

	t.Run("block expires", func(t *testing.T) {
		now = now.Add(limiterBaseBlock + time.Second)
		if ok, _ := limiter.Allow("a@x.com", "1.1.1.1"); !ok {
			t.Fatal("block should have expired")
		}
	})

	t.Run("reset clears state", func(t *testing.T) {
		limiter.Fail("a@x.com", "1.1.1.1")
		limiter.Fail("a@x.com", "1.1.1.1")
		limiter.Reset("a@x.com", "1.1.1.1")
		if ok, _ := limiter.Allow("a@x.com", "1.1.1.1"); !ok {
			t.Fatal("reset should clear the counter")
		}
	})

	t.Run("stale entries swept", func(t *testing.T) {
		limiter.Fail("stale@x.com", "3.3.3.3")
		now = now.Add(limiterResetAfter + time.Minute)
		limiter.Allow("other@x.com", "4.4.4.4") // triggers sweep
		limiter.mu.Lock()
		_, exists := limiter.entries["stale@x.com|3.3.3.3"]
		limiter.mu.Unlock()
		if exists {
			t.Fatal("stale entry should have been swept")
		}
	})
}
