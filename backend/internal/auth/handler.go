package auth

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/jackc/pgx/v5/pgxpool"
)

const minPasswordLength = 10

type Handler struct {
	pool            *pgxpool.Pool
	repo            Repository
	provider        IdentityProvider
	limiter         *LoginLimiter
	allowOpenSignup bool
	secureCookies   bool
}

func NewHandler(pool *pgxpool.Pool, allowOpenSignup, secureCookies bool) *Handler {
	handler := &Handler{
		pool:            pool,
		limiter:         NewLoginLimiter(),
		allowOpenSignup: allowOpenSignup,
		secureCookies:   secureCookies,
	}
	if pool != nil {
		handler.repo = NewRepository(pool)
		handler.provider = NewLocalProvider(pool)
	}
	return handler
}

type sessionResponse struct {
	Token     string    `json:"token"`
	ExpiresAt time.Time `json:"expiresAt"`
	User      User      `json:"user"`
}

type registerRequest struct {
	Email            string `json:"email"`
	Password         string `json:"password"`
	Name             string `json:"name"`
	OrganizationName string `json:"organizationName"`
}

func (h *Handler) Register(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var req registerRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	if err := validateEmail(req.Email); err != nil {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}
	if len(req.Password) < minPasswordLength {
		apijson.Error(w, http.StatusBadRequest, fmt.Sprintf("password must be at least %d characters", minPasswordLength))
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	userCount, err := h.repo.CountUsers(r.Context())
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to check registration state")
		return
	}
	// First user bootstraps the platform; afterwards invitations are the path
	// unless open signup is explicitly enabled.
	if userCount > 0 && !h.allowOpenSignup {
		apijson.Error(w, http.StatusForbidden, "open signup is disabled; ask for an invitation")
		return
	}

	passwordHash, err := HashPassword(req.Password)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to hash password")
		return
	}
	user, err := h.repo.CreateUser(r.Context(), req.Email, strings.TrimSpace(req.Name), &passwordHash, "local")
	if err != nil {
		if IsUniqueViolation(err) {
			apijson.Error(w, http.StatusConflict, "an account with this email already exists")
			return
		}
		apijson.Error(w, http.StatusInternalServerError, "failed to create user")
		return
	}

	orgName := strings.TrimSpace(req.OrganizationName)
	if orgName == "" {
		orgName = user.Name + "'s Organization"
	}
	if _, err := h.repo.CreateOrganization(r.Context(), orgName, user.ID); err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to create organization")
		return
	}

	h.startSession(w, r, user, http.StatusCreated)
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var req loginRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	email := NormalizeEmail(req.Email)
	ip := clientIP(r)

	if allowed, wait := h.limiter.Allow(email, ip); !allowed {
		w.Header().Set("Retry-After", fmt.Sprintf("%d", int(wait.Seconds())+1))
		apijson.Error(w, http.StatusTooManyRequests, "too many failed attempts; retry later")
		return
	}

	identity, err := h.provider.Authenticate(r.Context(), Credentials{Email: email, Password: req.Password})
	if errors.Is(err, ErrInvalidCredentials) {
		h.limiter.Fail(email, ip)
		apijson.Error(w, http.StatusUnauthorized, "invalid email or password")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "authentication failed")
		return
	}
	h.limiter.Reset(email, ip)

	user, err := h.repo.UserByEmail(r.Context(), identity.Email)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to load user")
		return
	}
	h.startSession(w, r, user, http.StatusOK)
}

func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	if token := TokenFromRequest(r); token != "" {
		if err := h.repo.RevokeSession(r.Context(), token); err != nil {
			apijson.Error(w, http.StatusInternalServerError, "failed to revoke session")
			return
		}
	}
	http.SetCookie(w, &http.Cookie{
		Name: SessionCookieName, Value: "", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: h.secureCookies, SameSite: http.SameSiteLaxMode,
	})
	apijson.Write(w, http.StatusOK, map[string]string{"status": "logged_out"})
}

func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	user, ok := h.sessionUser(w, r)
	if !ok {
		return
	}
	memberships, err := h.repo.MembershipsForUser(r.Context(), user.ID)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to load organizations")
		return
	}
	apijson.Write(w, http.StatusOK, map[string]any{"user": user, "orgs": memberships})
}

type acceptInvitationRequest struct {
	Token    string `json:"token"`
	Name     string `json:"name"`
	Password string `json:"password"`
}

func (h *Handler) AcceptInvitation(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var req acceptInvitationRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	invitation, err := h.repo.InvitationByToken(r.Context(), req.Token)
	if errors.Is(err, ErrNotFound) {
		apijson.Error(w, http.StatusBadRequest, "invitation token is invalid or expired")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to resolve invitation")
		return
	}

	user, err := h.repo.UserByEmail(r.Context(), invitation.Email)
	if errors.Is(err, ErrNotFound) {
		// New user: the invitee sets name + password on acceptance.
		if strings.TrimSpace(req.Name) == "" {
			apijson.Error(w, http.StatusBadRequest, "name is required for a new account")
			return
		}
		if len(req.Password) < minPasswordLength {
			apijson.Error(w, http.StatusBadRequest, fmt.Sprintf("password must be at least %d characters", minPasswordLength))
			return
		}
		passwordHash, hashErr := HashPassword(req.Password)
		if hashErr != nil {
			apijson.Error(w, http.StatusInternalServerError, "failed to hash password")
			return
		}
		user, err = h.repo.CreateUser(r.Context(), invitation.Email, strings.TrimSpace(req.Name), &passwordHash, "local")
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to resolve user")
		return
	}

	if err := h.repo.AcceptInvitation(r.Context(), invitation.ID, user.ID); err != nil {
		if errors.Is(err, ErrNotFound) {
			apijson.Error(w, http.StatusBadRequest, "invitation token is invalid or expired")
			return
		}
		apijson.Error(w, http.StatusInternalServerError, "failed to accept invitation")
		return
	}
	h.startSession(w, r, user, http.StatusOK)
}

func (h *Handler) ListOrganizations(w http.ResponseWriter, r *http.Request) {
	user, ok := h.sessionUser(w, r)
	if !ok {
		return
	}
	orgs, err := h.repo.OrganizationsForUser(r.Context(), user.ID)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to list organizations")
		return
	}
	apijson.Write(w, http.StatusOK, orgs)
}

type createWorkspaceRequest struct {
	Name     string `json:"name"`
	Timezone string `json:"timezone"`
}

func (h *Handler) CreateWorkspace(w http.ResponseWriter, r *http.Request) {
	orgID, _, ok := h.requireOrgRole(w, r, "admin")
	if !ok {
		return
	}
	var req createWorkspaceRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}
	workspace, err := h.repo.CreateWorkspace(r.Context(), orgID, strings.TrimSpace(req.Name), req.Timezone)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to create workspace")
		return
	}
	apijson.Write(w, http.StatusCreated, workspace)
}

func (h *Handler) ListMembers(w http.ResponseWriter, r *http.Request) {
	orgID, _, ok := h.requireOrgRole(w, r, "member")
	if !ok {
		return
	}
	members, err := h.repo.Members(r.Context(), orgID)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to list members")
		return
	}
	apijson.Write(w, http.StatusOK, members)
}

type updateMemberRequest struct {
	Role string `json:"role"`
}

func (h *Handler) UpdateMember(w http.ResponseWriter, r *http.Request) {
	orgID, caller, ok := h.requireOrgRole(w, r, "admin")
	if !ok {
		return
	}
	var req updateMemberRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	if _, valid := roleRank[req.Role]; !valid {
		apijson.Error(w, http.StatusBadRequest, "role must be one of owner, admin, member, viewer")
		return
	}
	targetUserID := r.PathValue("userId")
	if !h.ownerGateAllows(w, r, orgID, caller, targetUserID, req.Role) {
		return
	}
	member, err := h.repo.UpdateMemberRole(r.Context(), orgID, targetUserID, req.Role)
	if errors.Is(err, ErrLastOwner) {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}
	if errors.Is(err, ErrNotFound) {
		apijson.Error(w, http.StatusNotFound, "member not found")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to update member")
		return
	}
	apijson.Write(w, http.StatusOK, member)
}

func (h *Handler) RemoveMember(w http.ResponseWriter, r *http.Request) {
	orgID, caller, ok := h.requireOrgRole(w, r, "admin")
	if !ok {
		return
	}
	targetUserID := r.PathValue("userId")
	if !h.ownerGateAllows(w, r, orgID, caller, targetUserID, "") {
		return
	}
	err := h.repo.RemoveMember(r.Context(), orgID, targetUserID)
	if errors.Is(err, ErrLastOwner) {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}
	if errors.Is(err, ErrNotFound) {
		apijson.Error(w, http.StatusNotFound, "member not found")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to remove member")
		return
	}
	apijson.Write(w, http.StatusOK, map[string]string{"status": "removed"})
}

func (h *Handler) ListInvitations(w http.ResponseWriter, r *http.Request) {
	orgID, _, ok := h.requireOrgRole(w, r, "admin")
	if !ok {
		return
	}
	invitations, err := h.repo.PendingInvitations(r.Context(), orgID)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to list invitations")
		return
	}
	apijson.Write(w, http.StatusOK, invitations)
}

type createInvitationRequest struct {
	Email string `json:"email"`
	Role  string `json:"role"`
}

func (h *Handler) CreateInvitation(w http.ResponseWriter, r *http.Request) {
	orgID, caller, ok := h.requireOrgRole(w, r, "admin")
	if !ok {
		return
	}
	var req createInvitationRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	if err := validateEmail(req.Email); err != nil {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.Role == "" {
		req.Role = "member"
	}
	if _, valid := roleRank[req.Role]; !valid {
		apijson.Error(w, http.StatusBadRequest, "role must be one of owner, admin, member, viewer")
		return
	}
	if req.Role == "owner" {
		if !h.hasRole(r, orgID, caller.ID, "owner") {
			apijson.Error(w, http.StatusForbidden, "only an owner can invite another owner")
			return
		}
	}
	invitation, err := h.repo.CreateInvitation(r.Context(), orgID, req.Email, req.Role)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to create invitation")
		return
	}
	apijson.Write(w, http.StatusCreated, invitation)
}

// startSession creates the session, sets the cookie and writes the response.
func (h *Handler) startSession(w http.ResponseWriter, r *http.Request, user User, status int) {
	token, session, err := h.repo.CreateSession(r.Context(), user.ID, clientIP(r), r.UserAgent())
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to create session")
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name: SessionCookieName, Value: token, Path: "/",
		Expires: session.ExpiresAt, HttpOnly: true, Secure: h.secureCookies,
		SameSite: http.SameSiteLaxMode,
	})
	apijson.Write(w, status, sessionResponse{Token: token, ExpiresAt: session.ExpiresAt, User: user})
}

// sessionUser resolves the caller from context (middleware) or, when auth is
// disabled, directly from the request token.
func (h *Handler) sessionUser(w http.ResponseWriter, r *http.Request) (User, bool) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return User{}, false
	}
	if user, ok := UserFromContext(r.Context()); ok {
		return user, true
	}
	user, _, err := h.repo.UserByToken(r.Context(), TokenFromRequest(r))
	if errors.Is(err, ErrNoSession) {
		apijson.Error(w, http.StatusUnauthorized, "authentication required")
		return User{}, false
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to resolve session")
		return User{}, false
	}
	return user, true
}

// requireOrgRole authenticates the caller and checks their role in the org
// from the path. Returns the org id and the caller on success.
func (h *Handler) requireOrgRole(w http.ResponseWriter, r *http.Request, minimum string) (string, User, bool) {
	user, ok := h.sessionUser(w, r)
	if !ok {
		return "", User{}, false
	}
	orgID := r.PathValue("orgId")
	role, err := h.repo.RoleInOrganization(r.Context(), orgID, user.ID)
	if errors.Is(err, ErrNotFound) {
		apijson.Error(w, http.StatusForbidden, "not a member of this organization")
		return "", User{}, false
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to resolve membership")
		return "", User{}, false
	}
	if !RoleAtLeast(role, minimum) {
		apijson.Error(w, http.StatusForbidden, "insufficient role for this operation")
		return "", User{}, false
	}
	return orgID, user, true
}

// ownerGateAllows enforces the owner-only rules on member changes: touching a
// member who is an owner, or granting the owner role, requires the caller to
// be an owner.
func (h *Handler) ownerGateAllows(w http.ResponseWriter, r *http.Request, orgID string, caller User, targetUserID, newRole string) bool {
	targetRole, err := h.repo.RoleInOrganization(r.Context(), orgID, targetUserID)
	if errors.Is(err, ErrNotFound) {
		apijson.Error(w, http.StatusNotFound, "member not found")
		return false
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to resolve member")
		return false
	}
	if targetRole != "owner" && newRole != "owner" {
		return true
	}
	if !h.hasRole(r, orgID, caller.ID, "owner") {
		apijson.Error(w, http.StatusForbidden, "owner role changes require an owner")
		return false
	}
	return true
}

func (h *Handler) hasRole(r *http.Request, orgID, userID, minimum string) bool {
	role, err := h.repo.RoleInOrganization(r.Context(), orgID, userID)
	return err == nil && RoleAtLeast(role, minimum)
}

func validateEmail(email string) error {
	email = NormalizeEmail(email)
	at := strings.Index(email, "@")
	if at < 1 || at == len(email)-1 || len(email) > 254 {
		return errors.New("a valid email is required")
	}
	return nil
}

func clientIP(r *http.Request) string {
	if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
		if comma := strings.Index(forwarded, ","); comma > 0 {
			return strings.TrimSpace(forwarded[:comma])
		}
		return forwarded
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}
