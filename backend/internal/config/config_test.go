package config

import (
	"testing"
	"time"
)

func TestLoadDefaults(t *testing.T) {
	t.Setenv("APP_ENV", "")
	t.Setenv("DATABASE_URL", "")
	t.Setenv("DB_MAX_CONNS", "")
	t.Setenv("LOG_LEVEL", "")
	t.Setenv("PORT", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}

	if cfg.AppEnv != "development" {
		t.Fatalf("AppEnv = %q, want development", cfg.AppEnv)
	}
	if cfg.Port != "8080" {
		t.Fatalf("Port = %q, want 8080", cfg.Port)
	}
	if cfg.LogLevel != "info" {
		t.Fatalf("LogLevel = %q, want info", cfg.LogLevel)
	}
	if cfg.DBMaxConns != 5 {
		t.Fatalf("DBMaxConns = %d, want 5", cfg.DBMaxConns)
	}
	if cfg.DBStatementTimeout != 10*time.Second {
		t.Fatalf("DBStatementTimeout = %v, want 10s", cfg.DBStatementTimeout)
	}
	if cfg.RequestTimeout != 15*time.Second {
		t.Fatalf("RequestTimeout = %v, want 15s", cfg.RequestTimeout)
	}
	if cfg.WriteTimeout != 30*time.Second {
		t.Fatalf("WriteTimeout = %v, want 30s", cfg.WriteTimeout)
	}
}

func TestLoadTimeouts(t *testing.T) {
	tests := []struct {
		name    string
		envKey  string
		value   string
		wantErr bool
	}{
		{name: "custom statement timeout", envKey: "DB_STATEMENT_TIMEOUT_MS", value: "2500", wantErr: false},
		{name: "zero statement timeout rejected", envKey: "DB_STATEMENT_TIMEOUT_MS", value: "0", wantErr: true},
		{name: "non-numeric statement timeout rejected", envKey: "DB_STATEMENT_TIMEOUT_MS", value: "fast", wantErr: true},
		{name: "custom request timeout", envKey: "HTTP_REQUEST_TIMEOUT_MS", value: "5000", wantErr: false},
		{name: "zero request timeout rejected", envKey: "HTTP_REQUEST_TIMEOUT_MS", value: "0", wantErr: true},
		{name: "custom write timeout", envKey: "HTTP_WRITE_TIMEOUT_MS", value: "60000", wantErr: false},
		{name: "zero write timeout rejected", envKey: "HTTP_WRITE_TIMEOUT_MS", value: "0", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv(tt.envKey, tt.value)
			_, err := Load()
			if (err != nil) != tt.wantErr {
				t.Fatalf("Load() error = %v, wantErr = %v", err, tt.wantErr)
			}
		})
	}
}

func TestLoadRejectsInvalidLogLevel(t *testing.T) {
	t.Setenv("LOG_LEVEL", "trace")

	_, err := Load()
	if err == nil {
		t.Fatal("Load() error = nil, want error")
	}
}

func TestLoadRejectsInvalidDBMaxConns(t *testing.T) {
	t.Setenv("DB_MAX_CONNS", "0")

	_, err := Load()
	if err == nil {
		t.Fatal("Load() error = nil, want error")
	}
}
