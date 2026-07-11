package audit

import (
	"log/slog"
	"net/http"
	"strconv"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool        *pgxpool.Pool
	workspaceID func(*http.Request) string
}

func NewHandler(pool *pgxpool.Pool, workspaceID func(*http.Request) string) Handler {
	return Handler{pool: pool, workspaceID: workspaceID}
}

func (h Handler) List(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	events, err := NewRecorder(h.pool).List(
		r.Context(),
		h.workspaceID(r),
		r.URL.Query().Get("resource_type"),
		r.URL.Query().Get("action"),
		limit,
	)
	if err != nil {
		slog.Error("failed to list audit events", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list audit events")
		return
	}

	apijson.Write(w, http.StatusOK, events)
}
