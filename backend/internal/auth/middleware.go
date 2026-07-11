package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/audit"
)

// SessionCookieName carries the opaque session token in browsers; API
// clients send the same token as `Authorization: Bearer`.
const SessionCookieName = "cp_session"

type userContextKey struct{}

func WithUser(ctx context.Context, user User) context.Context {
	return context.WithValue(ctx, userContextKey{}, user)
}

func UserFromContext(ctx context.Context) (User, bool) {
	user, ok := ctx.Value(userContextKey{}).(User)
	return user, ok
}

// TokenFromRequest extracts the session token: Bearer header first (API
// clients), then the cookie (browsers).
func TokenFromRequest(r *http.Request) string {
	if header := r.Header.Get("Authorization"); strings.HasPrefix(header, "Bearer ") {
		return strings.TrimPrefix(header, "Bearer ")
	}
	if cookie, err := r.Cookie(SessionCookieName); err == nil {
		return cookie.Value
	}
	return ""
}

var roleRank = map[string]int{"viewer": 1, "member": 2, "admin": 3, "owner": 4}

// RoleAtLeast reports whether role meets the minimum required role.
func RoleAtLeast(role, minimum string) bool {
	return roleRank[role] >= roleRank[minimum]
}

// Middleware enforces sessions and org-role RBAC when mode is "required".
// With mode "disabled" every request passes through untouched (the interim
// X-Actor-* header behavior), while the auth endpoints themselves keep
// working so the frontend can integrate before the flip.
type Middleware struct {
	repo Repository
	mode string
}

func NewMiddleware(repo Repository, mode string) Middleware {
	return Middleware{repo: repo, mode: mode}
}

// publicPaths never require a session: they are how you get one.
var publicPaths = map[string]bool{
	"POST /api/v1/auth/register":           true,
	"POST /api/v1/auth/login":              true,
	"POST /api/v1/auth/invitations/accept": true,
}

// adminResources are workspace-scoped route prefixes whose mutations need
// admin (settings/secrets/channels per the RBAC matrix).
var adminResources = []string{"/api/v1/channels", "/api/v1/mcp-servers"}

func (m Middleware) Wrap(next http.Handler) http.Handler {
	if m.mode != "required" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		if !strings.HasPrefix(path, "/api/v1/") || publicPaths[r.Method+" "+path] {
			next.ServeHTTP(w, r)
			return
		}

		user, _, err := m.repo.UserByToken(r.Context(), TokenFromRequest(r))
		if errors.Is(err, ErrNoSession) {
			apijson.Error(w, http.StatusUnauthorized, "authentication required")
			return
		}
		if err != nil {
			apijson.Error(w, http.StatusInternalServerError, "failed to resolve session")
			return
		}

		ctx := WithUser(r.Context(), user)
		ctx = audit.WithActor(ctx, audit.Actor{ID: user.ID, Email: user.Email})
		r = r.WithContext(ctx)

		// Session-only routes: /auth/* (me, logout) and /organizations/*
		// (role against the org in the path, checked in the handler).
		if strings.HasPrefix(path, "/api/v1/auth/") || strings.HasPrefix(path, "/api/v1/organizations") {
			next.ServeHTTP(w, r)
			return
		}

		// Workspace-scoped domain routes: the workspace must belong to an org
		// the user is a member of, and the method maps to a minimum role.
		workspaceID := requestWorkspaceID(r)
		_, role, err := m.repo.RoleForWorkspace(r.Context(), workspaceID, user.ID)
		if errors.Is(err, ErrNotFound) {
			apijson.Error(w, http.StatusForbidden, "workspace is not accessible to this user")
			return
		}
		if err != nil {
			apijson.Error(w, http.StatusInternalServerError, "failed to resolve workspace access")
			return
		}

		minimum := "member"
		if r.Method == http.MethodGet {
			minimum = "viewer"
		} else {
			for _, prefix := range adminResources {
				if strings.HasPrefix(path, prefix) {
					minimum = "admin"
					break
				}
			}
		}
		if !RoleAtLeast(role, minimum) {
			apijson.Error(w, http.StatusForbidden, "insufficient role for this operation")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// requestWorkspaceID mirrors the resolution the domain handlers use
// (X-Workspace-ID header, workspace_id query, "default").
func requestWorkspaceID(r *http.Request) string {
	if value := r.Header.Get("X-Workspace-ID"); value != "" {
		return value
	}
	if value := r.URL.Query().Get("workspace_id"); value != "" {
		return value
	}
	return "default"
}
