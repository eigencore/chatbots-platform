package llm

import (
	"encoding/json"
	"log/slog"
	"net/http"
)

type Handler struct {
	catalog Catalog
}

func NewHandler(catalog Catalog) Handler {
	return Handler{catalog: catalog}
}

func (h Handler) ListProviders(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, h.catalog.Providers)
}

func (h Handler) ListModels(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, h.catalog.Models())
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		slog.Error("failed to write json response", "error", err)
	}
}
