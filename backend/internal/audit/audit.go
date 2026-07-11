// Package audit records domain mutations into the global audit_events table
// (append-only) and serves the read feed.
package audit

import (
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Event struct {
	ID           string          `json:"id"`
	WorkspaceID  string          `json:"workspaceId"`
	ActorID      string          `json:"actorId"`
	ActorEmail   string          `json:"actorEmail"`
	Action       string          `json:"action"`
	ResourceType string          `json:"resourceType"`
	ResourceID   string          `json:"resourceId"`
	ResourceName string          `json:"resourceName"`
	Severity     string          `json:"severity"`
	RequestID    string          `json:"requestId"`
	IPAddress    string          `json:"ipAddress"`
	PayloadJSON  json.RawMessage `json:"payloadJson"`
	CreatedAt    time.Time       `json:"createdAt"`
}

type Recorder struct {
	pool *pgxpool.Pool
}

func NewRecorder(pool *pgxpool.Pool) Recorder {
	return Recorder{pool: pool}
}

// Record inserts the event. Auditing is best-effort relative to the mutation
// it describes: callers should use RecordOrLog unless they need the error.
func (r Recorder) Record(ctx context.Context, event Event) error {
	eventID, err := id.New("audevt")
	if err != nil {
		return err
	}
	if event.Severity == "" {
		event.Severity = "info"
	}
	payload := event.PayloadJSON
	if len(payload) == 0 || !json.Valid(payload) {
		payload = []byte(`{}`)
	}
	_, err = r.pool.Exec(ctx, `
		INSERT INTO audit_events (id, workspace_id, actor_id, actor_email, action, resource_type,
			resource_id, resource_name, severity, request_id, ip_address, payload_json)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
	`, eventID, event.WorkspaceID, event.ActorID, event.ActorEmail, event.Action, event.ResourceType,
		event.ResourceID, event.ResourceName, event.Severity, event.RequestID, event.IPAddress, payload)
	return err
}

// RecordOrLog records the event and logs instead of failing the caller's
// mutation when the insert fails.
func (r Recorder) RecordOrLog(ctx context.Context, event Event) {
	if err := r.Record(ctx, event); err != nil {
		slog.Error("failed to record audit event",
			"error", err,
			"resourceType", event.ResourceType,
			"resourceId", event.ResourceID,
			"action", event.Action,
		)
	}
}

// Actor identifies who performed a mutation. The auth middleware stores it in
// the request context; when absent (AUTH_MODE=disabled) the X-Actor-* headers
// remain the interim source.
type Actor struct {
	ID    string
	Email string
}

type actorContextKey struct{}

func WithActor(ctx context.Context, actor Actor) context.Context {
	return context.WithValue(ctx, actorContextKey{}, actor)
}

func ActorFromContext(ctx context.Context) (Actor, bool) {
	actor, ok := ctx.Value(actorContextKey{}).(Actor)
	return actor, ok
}

// FromRequest fills the actor/network fields — from the session (context)
// when auth is on, else from the X-Actor-* headers.
func FromRequest(r *http.Request, workspaceID string) Event {
	actorID := r.Header.Get("X-Actor-ID")
	if actorID == "" {
		actorID = "local-dev"
	}
	actorEmail := r.Header.Get("X-Actor-Email")
	if actorEmail == "" {
		actorEmail = "local-dev@chatbots-platform.local"
	}
	if actor, ok := ActorFromContext(r.Context()); ok {
		actorID, actorEmail = actor.ID, actor.Email
	}
	ip := r.Header.Get("X-Forwarded-For")
	if ip == "" {
		if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
			ip = host
		} else {
			ip = r.RemoteAddr
		}
	}
	return Event{
		WorkspaceID: workspaceID,
		ActorID:     actorID,
		ActorEmail:  actorEmail,
		RequestID:   r.Header.Get("X-Request-ID"),
		IPAddress:   ip,
	}
}

// List returns the newest events, optionally filtered.
func (r Recorder) List(ctx context.Context, workspaceID, resourceType, action string, limit int) ([]Event, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, workspace_id, actor_id, actor_email, action, resource_type, resource_id,
			resource_name, severity, request_id, ip_address, payload_json, created_at
		FROM audit_events
		WHERE workspace_id = $1
			AND ($2 = '' OR resource_type = $2)
			AND ($3 = '' OR action = $3)
		ORDER BY created_at DESC
		LIMIT $4
	`, workspaceID, resourceType, action, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	events := make([]Event, 0)
	for rows.Next() {
		var event Event
		if err := rows.Scan(&event.ID, &event.WorkspaceID, &event.ActorID, &event.ActorEmail, &event.Action,
			&event.ResourceType, &event.ResourceID, &event.ResourceName, &event.Severity, &event.RequestID,
			&event.IPAddress, &event.PayloadJSON, &event.CreatedAt); err != nil {
			return nil, err
		}
		events = append(events, event)
	}
	return events, rows.Err()
}
