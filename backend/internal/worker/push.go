// Push mode (QUEUE_DRIVER=cloudtasks): Cloud Tasks POSTs each delivery to
// /internal/tasks/execute and owns retry scheduling; the endpoint executes
// the same Handlers the polling loop uses and keeps the queue_tasks row in
// sync (running → succeeded / queued-awaiting-redelivery / dead_lettered).
// Response contract: 2xx = done (no redelivery), 5xx = retry.
package worker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
)

// TokenVerifier checks the OIDC bearer token Cloud Tasks attaches to every
// delivery and returns the verified email of the signing service account.
// Production uses Google's validator (NewGoogleTokenVerifier); tests fake it.
type TokenVerifier interface {
	Verify(ctx context.Context, token string, audience string) (email string, err error)
}

// TokenVerifierFunc adapts a function to TokenVerifier.
type TokenVerifierFunc func(ctx context.Context, token string, audience string) (string, error)

func (f TokenVerifierFunc) Verify(ctx context.Context, token string, audience string) (string, error) {
	return f(ctx, token, audience)
}

// PushStore is the queue_tasks bookkeeping the push endpoint needs.
// Implemented by queue.PostgresClient.
type PushStore interface {
	ClaimByID(ctx context.Context, taskID string, workerID string) (*queue.Task, error)
	Succeed(ctx context.Context, taskID string) error
	FailPush(ctx context.Context, taskID string, taskErr error, deadLetter bool) error
}

type PushServerConfig struct {
	// Audience the OIDC token must be minted for: the worker's own URL
	// (CLOUD_TASKS_WORKER_URL).
	Audience string
	// ServiceAccount is the only email allowed to invoke the endpoint
	// (CLOUD_TASKS_SERVICE_ACCOUNT).
	ServiceAccount string
	// MaxAttempts mirrors the Cloud Tasks queue max_attempts so the worker
	// can dead-letter the DB row on the final delivery.
	MaxAttempts int
	WorkerID    string
}

type PushServer struct {
	store    PushStore
	verifier TokenVerifier
	handlers map[string]Handler
	cfg      PushServerConfig
	logger   *slog.Logger
}

func NewPushServer(store PushStore, verifier TokenVerifier, cfg PushServerConfig, logger *slog.Logger) *PushServer {
	if cfg.MaxAttempts < 1 {
		cfg.MaxAttempts = 5
	}
	return &PushServer{
		store:    store,
		verifier: verifier,
		handlers: map[string]Handler{},
		cfg:      cfg,
		logger:   logger,
	}
}

func (s *PushServer) Register(handler Handler) error {
	kind := handler.Kind()
	if kind == "" {
		return fmt.Errorf("worker: handler has empty kind")
	}
	if _, exists := s.handlers[kind]; exists {
		return fmt.Errorf("worker: handler for %q registered twice", kind)
	}
	s.handlers[kind] = handler
	return nil
}

// Routes returns the HTTP handler Cloud Run serves in push mode.
func (s *PushServer) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		apijson.Write(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("POST "+queue.PushPath, s.execute)
	return mux
}

func (s *PushServer) execute(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || token == "" {
		apijson.Error(w, http.StatusUnauthorized, "missing bearer token")
		return
	}
	email, err := s.verifier.Verify(ctx, token, s.cfg.Audience)
	if err != nil {
		s.logger.Warn("push delivery with invalid OIDC token", "error", err)
		apijson.Error(w, http.StatusUnauthorized, "invalid token")
		return
	}
	if !strings.EqualFold(email, s.cfg.ServiceAccount) {
		s.logger.Warn("push delivery from unexpected service account", "email", email)
		apijson.Error(w, http.StatusUnauthorized, "unexpected service account")
		return
	}

	var payload queue.PushPayload
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&payload); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid payload")
		return
	}
	if payload.TaskID == "" {
		apijson.Error(w, http.StatusBadRequest, "taskId is required")
		return
	}
	logger := s.logger.With("taskId", payload.TaskID, "kind", payload.Kind)

	task, err := s.store.ClaimByID(ctx, payload.TaskID, s.cfg.WorkerID)
	switch {
	case errors.Is(err, queue.ErrTaskSettled):
		// Redelivery of a finished task: acknowledge, never re-execute.
		apijson.Write(w, http.StatusOK, map[string]string{"status": "already_settled"})
		return
	case errors.Is(err, queue.ErrTaskNotFound):
		// No record — nothing to execute. 404 lets Cloud Tasks retry a few
		// times (covers operator surgery on the table) and then give up.
		logger.Error("push delivery for unknown task")
		apijson.Error(w, http.StatusNotFound, "unknown task")
		return
	case err != nil:
		logger.Error("failed to claim pushed task", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "claim failed")
		return
	}

	handler, ok := s.handlers[task.Kind]
	var taskErr error
	if !ok {
		// Deploy mismatch between enqueuer and worker; retrying may heal it
		// once the worker revision catches up.
		taskErr = fmt.Errorf("no handler for kind %q", task.Kind)
	} else {
		taskErr = handler.Handle(ctx, *task)
	}

	// Settle on a detached context: Cloud Run cancels the request context on
	// timeout, and an unsettled row would sit 'running' forever.
	settleCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()

	if taskErr == nil {
		if err := s.store.Succeed(settleCtx, task.ID); err != nil {
			// Handler side effects are idempotent; retry the delivery so the
			// record does not lie.
			logger.Error("failed to mark task succeeded", "error", err)
			apijson.Error(w, http.StatusInternalServerError, "settlement failed")
			return
		}
		logger.Info("task succeeded", "attempt", task.Attempt)
		apijson.Write(w, http.StatusOK, map[string]string{"status": "succeeded"})
		return
	}

	// X-CloudTasks-TaskRetryCount counts prior deliveries: 0 on the first,
	// so this delivery is attempt retryCount+1 of MaxAttempts.
	retryCount, _ := strconv.Atoi(r.Header.Get("X-CloudTasks-TaskRetryCount"))
	deadLetter := retryCount+1 >= s.cfg.MaxAttempts

	logger.Error("task failed", "error", taskErr, "attempt", task.Attempt, "deadLetter", deadLetter)
	if err := s.store.FailPush(settleCtx, task.ID, taskErr, deadLetter); err != nil {
		logger.Error("failed to settle failed task", "error", err)
	}
	if deadLetter {
		// Attempts exhausted: 200 stops redelivery deterministically even if
		// the queue's max_attempts drifted from CLOUD_TASKS_MAX_ATTEMPTS.
		apijson.Write(w, http.StatusOK, map[string]string{"status": "dead_lettered"})
		return
	}
	apijson.Error(w, http.StatusInternalServerError, "task failed")
}
