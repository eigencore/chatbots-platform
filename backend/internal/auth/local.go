package auth

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// LocalProvider authenticates email+password against the users table.
// Subject is the user id (stable even if the email changes).
type LocalProvider struct {
	pool *pgxpool.Pool
}

func NewLocalProvider(pool *pgxpool.Pool) LocalProvider {
	return LocalProvider{pool: pool}
}

func (LocalProvider) Name() string { return "local" }

// dummyHash keeps the work factor of a failed lookup comparable to a real
// verification so unknown emails are not distinguishable by timing.
var dummyHash = "$argon2id$v=19$m=65536,t=3,p=2$AAAAAAAAAAAAAAAAAAAAAA$JHF0BLNBBSPGuxfxNlSuqEyzTX7RNTnbrJm0y9139N4"

func (p LocalProvider) Authenticate(ctx context.Context, creds Credentials) (Identity, error) {
	email := NormalizeEmail(creds.Email)

	var (
		userID       string
		passwordHash *string
		name         string
		status       string
	)
	err := p.pool.QueryRow(ctx, `
		SELECT id, password_hash, name, status FROM users WHERE email = $1
	`, email).Scan(&userID, &passwordHash, &name, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		VerifyPassword(dummyHash, creds.Password)
		return Identity{}, ErrInvalidCredentials
	}
	if err != nil {
		return Identity{}, err
	}
	if passwordHash == nil {
		// Externally-provisioned user without a local password.
		VerifyPassword(dummyHash, creds.Password)
		return Identity{}, ErrInvalidCredentials
	}
	if !VerifyPassword(*passwordHash, creds.Password) || status != "active" {
		return Identity{}, ErrInvalidCredentials
	}
	return Identity{Provider: p.Name(), Subject: userID, Email: email, Name: name}, nil
}
