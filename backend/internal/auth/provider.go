// Package auth implements identity, sessions and RBAC.
//
// Identity is pluggable: an IdentityProvider authenticates credentials and
// returns a provider-scoped Identity. The handler layer then resolves that
// Identity against auth_identities (provider, subject) — creating the user and
// identity rows on first sight ("provisioning"). A future OAuth/OIDC, Firebase
// or JumpCloud provider drops in by validating its own assertion (ID token,
// SAML response, ...) inside Authenticate and mapping the external claims to
// Identity{Provider, Subject, Email, Name}; nothing else in the platform
// changes. Only the local email+password provider exists today.
package auth

import (
	"context"
	"errors"
)

// ErrInvalidCredentials is returned by providers for any authentication
// failure (unknown user, bad password, disabled account). Callers must not
// distinguish the cases to avoid user enumeration.
var ErrInvalidCredentials = errors.New("invalid credentials")

// Credentials is the union of what providers may need. Local uses
// Email+Password; token-based providers (OIDC, Firebase) use Assertion.
type Credentials struct {
	Email     string
	Password  string
	Assertion string
}

// Identity is a provider-scoped authenticated principal. Subject must be
// stable for the lifetime of the account within the provider (never an email
// for external IdPs — emails change).
type Identity struct {
	Provider string
	Subject  string
	Email    string
	Name     string
}

// IdentityProvider authenticates credentials against one identity backend.
type IdentityProvider interface {
	// Name is the value stored in auth_identities.provider.
	Name() string
	Authenticate(ctx context.Context, creds Credentials) (Identity, error)
}
