package health

import (
	"context"
	"net/http"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool *pgxpool.Pool
}

func NewHandler(pool *pgxpool.Pool) Handler {
	return Handler{pool: pool}
}

func (h Handler) Healthz(w http.ResponseWriter, r *http.Request) {
	apijson.Write(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h Handler) Readyz(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.Write(w, http.StatusServiceUnavailable, map[string]string{
			"status": "not_ready",
			"reason": "DATABASE_URL is not configured",
		})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()

	if err := h.pool.Ping(ctx); err != nil {
		apijson.Write(w, http.StatusServiceUnavailable, map[string]string{
			"status": "not_ready",
			"reason": "database ping failed",
		})
		return
	}

	apijson.Write(w, http.StatusOK, map[string]string{"status": "ready"})
}
