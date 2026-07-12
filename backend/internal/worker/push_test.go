package worker

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/queue"
)

const (
	testAudience = "https://worker.example.com"
	testSA       = "tasks@test-project.iam.gserviceaccount.com"
)

// okVerifier accepts the token "valid" as signed by the expected SA.
var okVerifier = TokenVerifierFunc(func(_ context.Context, token string, audience string) (string, error) {
	if audience != testAudience {
		return "", fmt.Errorf("unexpected audience %q", audience)
	}
	switch token {
	case "valid":
		return testSA, nil
	case "wrong-sa":
		return "intruder@evil.example.com", nil
	default:
		return "", errors.New("invalid token")
	}
})

type fakeStore struct {
	task        *queue.Task
	claimErr    error
	succeeded   []string
	failed      []string
	deadLetters []string
	succeedErr  error
}

func (f *fakeStore) ClaimByID(_ context.Context, taskID string, _ string) (*queue.Task, error) {
	if f.claimErr != nil {
		return nil, f.claimErr
	}
	task := *f.task
	task.ID = taskID
	return &task, nil
}

func (f *fakeStore) Succeed(_ context.Context, taskID string) error {
	if f.succeedErr != nil {
		return f.succeedErr
	}
	f.succeeded = append(f.succeeded, taskID)
	return nil
}

func (f *fakeStore) FailPush(_ context.Context, taskID string, _ error, deadLetter bool) error {
	if deadLetter {
		f.deadLetters = append(f.deadLetters, taskID)
		return nil
	}
	f.failed = append(f.failed, taskID)
	return nil
}

type stubHandler struct {
	kind string
	err  error
	seen []queue.Task
}

func (h *stubHandler) Kind() string { return h.kind }

func (h *stubHandler) Handle(_ context.Context, task queue.Task) error {
	h.seen = append(h.seen, task)
	return h.err
}

func newTestServer(t *testing.T, store *fakeStore, handler Handler) *PushServer {
	t.Helper()
	server := NewPushServer(store, okVerifier, PushServerConfig{
		Audience:       testAudience,
		ServiceAccount: testSA,
		MaxAttempts:    3,
		WorkerID:       "test-worker",
	}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if handler != nil {
		if err := server.Register(handler); err != nil {
			t.Fatalf("Register() error = %v", err)
		}
	}
	return server
}

func deliver(t *testing.T, server *PushServer, token string, body any, retryCount int) *httptest.ResponseRecorder {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("marshal body: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, queue.PushPath, bytes.NewReader(raw))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if retryCount >= 0 {
		req.Header.Set("X-CloudTasks-TaskRetryCount", strconv.Itoa(retryCount))
	}
	recorder := httptest.NewRecorder()
	server.Routes().ServeHTTP(recorder, req)
	return recorder
}

func TestPushExecuteSuccess(t *testing.T) {
	store := &fakeStore{task: &queue.Task{Kind: "ocr.run", Attempt: 1, MaxAttempts: 5}}
	handler := &stubHandler{kind: "ocr.run"}
	server := newTestServer(t, store, handler)

	rec := deliver(t, server, "valid", queue.PushPayload{TaskID: "task_1", Kind: "ocr.run"}, 0)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (body %s)", rec.Code, rec.Body)
	}
	if len(handler.seen) != 1 || handler.seen[0].ID != "task_1" {
		t.Fatalf("handler saw %+v, want task_1", handler.seen)
	}
	if len(store.succeeded) != 1 || store.succeeded[0] != "task_1" {
		t.Fatalf("succeeded = %v, want [task_1]", store.succeeded)
	}
}

func TestPushExecuteAuth(t *testing.T) {
	tests := []struct {
		name  string
		token string
	}{
		{"missing token", ""},
		{"invalid token", "garbage"},
		{"wrong service account", "wrong-sa"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			store := &fakeStore{task: &queue.Task{Kind: "ocr.run"}}
			handler := &stubHandler{kind: "ocr.run"}
			server := newTestServer(t, store, handler)

			rec := deliver(t, server, tt.token, queue.PushPayload{TaskID: "task_1", Kind: "ocr.run"}, 0)

			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401", rec.Code)
			}
			if len(handler.seen) != 0 {
				t.Fatal("handler must not run without valid auth")
			}
		})
	}
}

func TestPushExecuteIdempotency(t *testing.T) {
	store := &fakeStore{claimErr: queue.ErrTaskSettled}
	handler := &stubHandler{kind: "ocr.run"}
	server := newTestServer(t, store, handler)

	rec := deliver(t, server, "valid", queue.PushPayload{TaskID: "task_1", Kind: "ocr.run"}, 1)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 for settled task", rec.Code)
	}
	if len(handler.seen) != 0 {
		t.Fatal("settled task must not re-execute")
	}
}

func TestPushExecuteUnknownTask(t *testing.T) {
	store := &fakeStore{claimErr: queue.ErrTaskNotFound}
	server := newTestServer(t, store, &stubHandler{kind: "ocr.run"})

	rec := deliver(t, server, "valid", queue.PushPayload{TaskID: "task_missing", Kind: "ocr.run"}, 0)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
}

func TestPushExecuteFailureRetries(t *testing.T) {
	store := &fakeStore{task: &queue.Task{Kind: "ocr.run", Attempt: 1, MaxAttempts: 5}}
	handler := &stubHandler{kind: "ocr.run", err: errors.New("provider down")}
	server := newTestServer(t, store, handler)

	// retryCount 0 → attempt 1 of 3: retryable failure.
	rec := deliver(t, server, "valid", queue.PushPayload{TaskID: "task_1", Kind: "ocr.run"}, 0)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500 so Cloud Tasks retries", rec.Code)
	}
	if len(store.failed) != 1 || len(store.deadLetters) != 0 {
		t.Fatalf("failed=%v deadLetters=%v, want one retryable failure", store.failed, store.deadLetters)
	}
}

func TestPushExecuteFailureDeadLettersOnLastAttempt(t *testing.T) {
	store := &fakeStore{task: &queue.Task{Kind: "ocr.run", Attempt: 3, MaxAttempts: 5}}
	handler := &stubHandler{kind: "ocr.run", err: errors.New("still broken")}
	server := newTestServer(t, store, handler)

	// retryCount 2 → attempt 3 of 3: final attempt, dead-letter and stop.
	rec := deliver(t, server, "valid", queue.PushPayload{TaskID: "task_1", Kind: "ocr.run"}, 2)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 to stop redelivery after dead-letter", rec.Code)
	}
	if len(store.deadLetters) != 1 || store.deadLetters[0] != "task_1" {
		t.Fatalf("deadLetters = %v, want [task_1]", store.deadLetters)
	}
}

func TestPushExecuteUnknownKindFails(t *testing.T) {
	store := &fakeStore{task: &queue.Task{Kind: "kb.ingest_document"}}
	server := newTestServer(t, store, &stubHandler{kind: "ocr.run"})

	rec := deliver(t, server, "valid", queue.PushPayload{TaskID: "task_1", Kind: "kb.ingest_document"}, 0)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500 (deploy mismatch may heal on retry)", rec.Code)
	}
	if len(store.failed) != 1 {
		t.Fatalf("failed = %v, want the task settled as failed", store.failed)
	}
}

func TestPushExecuteBadPayload(t *testing.T) {
	server := newTestServer(t, &fakeStore{task: &queue.Task{Kind: "ocr.run"}}, &stubHandler{kind: "ocr.run"})

	req := httptest.NewRequest(http.MethodPost, queue.PushPath, bytes.NewReader([]byte("not json")))
	req.Header.Set("Authorization", "Bearer valid")
	rec := httptest.NewRecorder()
	server.Routes().ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
}

func TestPushExecuteMissingTaskID(t *testing.T) {
	server := newTestServer(t, &fakeStore{task: &queue.Task{Kind: "ocr.run"}}, &stubHandler{kind: "ocr.run"})

	rec := deliver(t, server, "valid", queue.PushPayload{Kind: "ocr.run"}, 0)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
}

func TestPushExecuteSucceedFailureRetries(t *testing.T) {
	store := &fakeStore{task: &queue.Task{Kind: "ocr.run"}, succeedErr: errors.New("db down")}
	server := newTestServer(t, store, &stubHandler{kind: "ocr.run"})

	rec := deliver(t, server, "valid", queue.PushPayload{TaskID: "task_1", Kind: "ocr.run"}, 0)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500 so the record catches up on redelivery", rec.Code)
	}
}

func TestPushHealthz(t *testing.T) {
	server := newTestServer(t, &fakeStore{task: &queue.Task{Kind: "ocr.run"}}, nil)

	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	server.Routes().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (no auth required)", rec.Code)
	}
}
