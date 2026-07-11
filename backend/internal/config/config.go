package config

import (
	"fmt"
	"os"
	"strconv"
	"time"
)

type Config struct {
	AppEnv             string
	DatabaseURL        string
	DBMaxConns         int32
	DBStatementTimeout time.Duration
	LogLevel           string
	Port               string
	PromptGitRepoPath  string
	RequestTimeout     time.Duration
	WriteTimeout       time.Duration
}

func Load() (Config, error) {
	cfg := Config{
		AppEnv:            getEnv("APP_ENV", "development"),
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		LogLevel:          getEnv("LOG_LEVEL", "info"),
		Port:              getEnv("PORT", "8080"),
		PromptGitRepoPath: getEnv("PROMPT_GIT_REPO_PATH", "./data/prompt-git"),
	}

	dbMaxConns, err := getEnvInt32("DB_MAX_CONNS", 5)
	if err != nil {
		return Config{}, err
	}
	cfg.DBMaxConns = dbMaxConns

	statementTimeoutMs, err := getEnvInt32("DB_STATEMENT_TIMEOUT_MS", 10_000)
	if err != nil {
		return Config{}, err
	}
	if statementTimeoutMs < 1 {
		return Config{}, fmt.Errorf("DB_STATEMENT_TIMEOUT_MS must be greater than 0")
	}
	cfg.DBStatementTimeout = time.Duration(statementTimeoutMs) * time.Millisecond

	requestTimeoutMs, err := getEnvInt32("HTTP_REQUEST_TIMEOUT_MS", 15_000)
	if err != nil {
		return Config{}, err
	}
	if requestTimeoutMs < 1 {
		return Config{}, fmt.Errorf("HTTP_REQUEST_TIMEOUT_MS must be greater than 0")
	}
	cfg.RequestTimeout = time.Duration(requestTimeoutMs) * time.Millisecond

	writeTimeoutMs, err := getEnvInt32("HTTP_WRITE_TIMEOUT_MS", 30_000)
	if err != nil {
		return Config{}, err
	}
	if writeTimeoutMs < 1 {
		return Config{}, fmt.Errorf("HTTP_WRITE_TIMEOUT_MS must be greater than 0")
	}
	cfg.WriteTimeout = time.Duration(writeTimeoutMs) * time.Millisecond

	if cfg.Port == "" {
		return Config{}, fmt.Errorf("PORT must not be empty")
	}

	switch cfg.LogLevel {
	case "debug", "info", "warn", "error":
	default:
		return Config{}, fmt.Errorf("LOG_LEVEL must be one of debug, info, warn, error")
	}

	if cfg.DBMaxConns < 1 {
		return Config{}, fmt.Errorf("DB_MAX_CONNS must be greater than 0")
	}

	return cfg, nil
}

func getEnv(key string, fallback string) string {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}
	return value
}

func getEnvInt32(key string, fallback int32) (int32, error) {
	value := os.Getenv(key)
	if value == "" {
		return fallback, nil
	}

	parsed, err := strconv.ParseInt(value, 10, 32)
	if err != nil {
		return 0, fmt.Errorf("%s must be a valid integer: %w", key, err)
	}

	return int32(parsed), nil
}
