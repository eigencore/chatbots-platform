package chat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool          *pgxpool.Pool
	workspace     func(*http.Request) string
	repo          Repository
	loop          Loop
	streamTimeout time.Duration
}

func NewHandler(pool *pgxpool.Pool, workspace func(*http.Request) string, loop Loop, streamTimeout time.Duration) *Handler {
	handler := &Handler{pool: pool, workspace: workspace, loop: loop, streamTimeout: streamTimeout}
	if pool != nil {
		handler.repo = NewRepository(pool)
	}
	return handler
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	conversations, err := h.repo.List(r.Context(), h.workspace(r))
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to list conversations")
		return
	}
	apijson.Write(w, http.StatusOK, conversations)
}

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var req CreateConversationRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	if req.AgentID == "" {
		apijson.Error(w, http.StatusBadRequest, "agentId is required")
		return
	}
	conversation, err := h.repo.Create(r.Context(), h.workspace(r), req)
	if errors.Is(err, ErrUnknownAgent) {
		apijson.Error(w, http.StatusBadRequest, "unknown agentId")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to create conversation")
		return
	}
	apijson.Write(w, http.StatusCreated, conversation)
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	conversation, err := h.repo.Get(r.Context(), h.workspace(r), r.PathValue("id"))
	if IsNotFound(err) {
		apijson.Error(w, http.StatusNotFound, "conversation not found")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to load conversation")
		return
	}
	apijson.Write(w, http.StatusOK, conversation)
}

func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var req UpdateConversationRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	conversation, err := h.repo.Update(r.Context(), h.workspace(r), r.PathValue("id"), req)
	if IsNotFound(err) {
		apijson.Error(w, http.StatusNotFound, "conversation not found")
		return
	}
	if err != nil {
		if strings.Contains(err.Error(), "status must be") {
			apijson.Error(w, http.StatusBadRequest, err.Error())
			return
		}
		apijson.Error(w, http.StatusInternalServerError, "failed to update conversation")
		return
	}
	apijson.Write(w, http.StatusOK, conversation)
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	err := h.repo.Archive(r.Context(), h.workspace(r), r.PathValue("id"))
	if IsNotFound(err) {
		apijson.Error(w, http.StatusNotFound, "conversation not found")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to archive conversation")
		return
	}
	apijson.Write(w, http.StatusOK, map[string]string{"status": "archived"})
}

func (h *Handler) ListMessages(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	messages, err := h.repo.Messages(r.Context(), h.workspace(r), r.PathValue("id"))
	if IsNotFound(err) {
		apijson.Error(w, http.StatusNotFound, "conversation not found")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to list messages")
		return
	}
	apijson.Write(w, http.StatusOK, messages)
}

// PostMessage persists the user message, then streams the agent loop as SSE.
func (h *Handler) PostMessage(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var req PostMessageRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	if strings.TrimSpace(req.Content) == "" {
		apijson.Error(w, http.StatusBadRequest, "content is required")
		return
	}

	conversation, err := h.repo.Get(r.Context(), h.workspace(r), r.PathValue("id"))
	if IsNotFound(err) {
		apijson.Error(w, http.StatusNotFound, "conversation not found")
		return
	}
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to load conversation")
		return
	}
	if conversation.Status != "active" {
		apijson.Error(w, http.StatusConflict, "conversation is archived")
		return
	}

	// The user message is durable before any streaming starts.
	userParts := []llmruntime.Part{{Type: "text", Text: req.Content}}
	if _, err := h.repo.AppendMessage(r.Context(), conversation.ID, "", "user", userParts, nil, nil, nil, nil); err != nil {
		apijson.Error(w, http.StatusInternalServerError, "failed to persist message")
		return
	}

	stream, err := newSSEStream(w)
	if err != nil {
		apijson.Error(w, http.StatusInternalServerError, err.Error())
		return
	}

	// The generic request timeout skips this route (middleware); the stream
	// gets its own generous ceiling instead.
	ctx, cancel := context.WithTimeout(r.Context(), h.streamTimeout)
	defer cancel()

	stopHeartbeat := stream.heartbeat(15 * time.Second)
	defer stopHeartbeat()

	if err := h.loop.Run(ctx, conversation, stream.send); err != nil {
		stream.send("error", map[string]string{"error": err.Error()})
	}
}

// sseStream serializes writes (loop events vs heartbeat) and disables the
// server WriteTimeout for this long-lived response.
type sseStream struct {
	mu      sync.Mutex
	w       http.ResponseWriter
	flusher http.Flusher
}

func newSSEStream(w http.ResponseWriter) (*sseStream, error) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		return nil, errors.New("streaming is not supported by this connection")
	}
	// Clear the per-response write deadline: SSE outlives HTTP_WRITE_TIMEOUT_MS.
	if err := http.NewResponseController(w).SetWriteDeadline(time.Time{}); err != nil {
		return nil, fmt.Errorf("streaming is not supported: %w", err)
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()
	return &sseStream{w: w, flusher: flusher}, nil
}

func (s *sseStream) send(event string, payload any) {
	encoded, err := json.Marshal(payload)
	if err != nil {
		encoded = []byte(`{"error":"unserializable event payload"}`)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	fmt.Fprintf(s.w, "event: %s\ndata: %s\n\n", event, encoded)
	s.flusher.Flush()
}

func (s *sseStream) comment(text string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fmt.Fprintf(s.w, ": %s\n\n", text)
	s.flusher.Flush()
}

// heartbeat keeps proxies from idling the connection out; returns a stop func.
func (s *sseStream) heartbeat(interval time.Duration) func() {
	done := make(chan struct{})
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				s.comment("heartbeat")
			}
		}
	}()
	return func() { close(done) }
}
