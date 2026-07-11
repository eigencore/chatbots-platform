package llm

import (
	"net/http"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
)

type Handler struct {
	catalog Catalog
}

func NewHandler(catalog Catalog) Handler {
	return Handler{catalog: catalog}
}

func (h Handler) ListProviders(w http.ResponseWriter, r *http.Request) {
	apijson.Write(w, http.StatusOK, h.catalog.Providers)
}

func (h Handler) ListModels(w http.ResponseWriter, r *http.Request) {
	apijson.Write(w, http.StatusOK, h.catalog.Models())
}
