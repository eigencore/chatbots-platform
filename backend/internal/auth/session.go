package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
)

// SessionTTL is how long a session lives without re-login.
const SessionTTL = 30 * 24 * time.Hour

// lastSeenResolution bounds how often last_seen_at is written.
const lastSeenResolution = time.Minute

var ErrNoSession = errors.New("no valid session")

type Session struct {
	ID         string
	UserID     string
	ExpiresAt  time.Time
	LastSeenAt time.Time
}

type User struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"createdAt"`
}

// NewSessionToken returns a 256-bit random opaque token and its SHA-256 hex,
// which is the only thing ever stored.
func NewSessionToken() (raw string, hash string, err error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", fmt.Errorf("auth: generate session token: %w", err)
	}
	raw = base64.RawURLEncoding.EncodeToString(buf)
	return raw, HashToken(raw), nil
}

func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// CreateSession stores a new session for the user and returns the raw token.
func (r Repository) CreateSession(ctx context.Context, userID, ip, userAgent string) (string, Session, error) {
	raw, hash, err := NewSessionToken()
	if err != nil {
		return "", Session{}, err
	}
	sessionID, err := id.New("sess")
	if err != nil {
		return "", Session{}, err
	}
	session := Session{ID: sessionID, UserID: userID}
	err = r.pool.QueryRow(ctx, `
		INSERT INTO sessions (id, user_id, token_hash, expires_at, ip, user_agent)
		VALUES ($1, $2, $3, NOW() + $4::interval, $5, $6)
		RETURNING expires_at, last_seen_at
	`, sessionID, userID, hash, SessionTTL.String(), ip, userAgent).Scan(&session.ExpiresAt, &session.LastSeenAt)
	if err != nil {
		return "", Session{}, err
	}
	return raw, session, nil
}

// UserByToken resolves a raw session token to its active user, refreshing
// last_seen_at at most once per lastSeenResolution.
func (r Repository) UserByToken(ctx context.Context, raw string) (User, Session, error) {
	if raw == "" {
		return User{}, Session{}, ErrNoSession
	}
	var (
		user    User
		session Session
	)
	err := r.pool.QueryRow(ctx, `
		SELECT s.id, s.user_id, s.expires_at, s.last_seen_at, u.id, u.email, u.name, u.status, u.created_at
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.status = 'active'
	`, HashToken(raw)).Scan(&session.ID, &session.UserID, &session.ExpiresAt, &session.LastSeenAt,
		&user.ID, &user.Email, &user.Name, &user.Status, &user.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, Session{}, ErrNoSession
	}
	if err != nil {
		return User{}, Session{}, err
	}

	if time.Since(session.LastSeenAt) >= lastSeenResolution {
		if _, err := r.pool.Exec(ctx, `
			UPDATE sessions SET last_seen_at = NOW()
			WHERE id = $1 AND last_seen_at < NOW() - $2::interval
		`, session.ID, lastSeenResolution.String()); err != nil {
			return User{}, Session{}, err
		}
	}
	return user, session, nil
}

// RevokeSession deletes the session for the raw token. Revoking an unknown
// token is not an error (logout is idempotent).
func (r Repository) RevokeSession(ctx context.Context, raw string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, HashToken(raw))
	return err
}
