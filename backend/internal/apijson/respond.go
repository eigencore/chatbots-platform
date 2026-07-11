package apijson

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
)

var ErrDatabaseNotConfigured = errors.New("database is not configured")

func Decode(r *http.Request, dst any) error {
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	return decoder.Decode(dst)
}

func Write(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		slog.Error("failed to write json response", "error", err)
	}
}

func Error(w http.ResponseWriter, status int, message string) {
	Write(w, status, map[string]string{"error": message})
}

func StorageUnavailable(w http.ResponseWriter) {
	Error(w, http.StatusServiceUnavailable, "DATABASE_URL is not configured")
}
