package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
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
	ChatStreamTimeout  time.Duration

	// ChatProviderMaxRetries caps total provider attempts per chat step
	// (first call + transient-error retries).
	ChatProviderMaxRetries int
	// ChatToolConcurrency bounds how many tool calls of one step run in
	// parallel.
	ChatToolConcurrency int
	// ChatHistoryTokenBudget caps the estimated tokens of the conversation
	// history sent to providers (DB persistence is never pruned).
	ChatHistoryTokenBudget int

	QueueDriver            string
	QueueVisibilityTimeout time.Duration
	WorkerConcurrency      int
	WorkerPollInterval     time.Duration

	// Cloud Tasks driver (QUEUE_DRIVER=cloudtasks). The DB row in queue_tasks
	// stays the record of every task; Cloud Tasks only does the dispatching.
	CloudTasksProject        string
	CloudTasksLocation       string
	CloudTasksQueuePrefix    string
	CloudTasksWorkerURL      string
	CloudTasksServiceAccount string
	// CloudTasksMaxAttempts must match max_attempts in the Cloud Tasks queue
	// config (deploy/gcp/05-queues.sh): the worker dead-letters the DB row on
	// the delivery it knows to be the last one.
	CloudTasksMaxAttempts int

	AuthMode            string
	AuthAllowOpenSignup bool
	TrustProxyHeaders   bool
	CORSAllowedOrigins  []string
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

	cfg.QueueDriver = getEnv("QUEUE_DRIVER", "postgres")
	switch cfg.QueueDriver {
	case "postgres", "cloudtasks":
	default:
		return Config{}, fmt.Errorf("QUEUE_DRIVER must be postgres or cloudtasks")
	}

	cfg.CloudTasksProject = os.Getenv("CLOUD_TASKS_PROJECT")
	cfg.CloudTasksLocation = os.Getenv("CLOUD_TASKS_LOCATION")
	cfg.CloudTasksQueuePrefix = getEnv("CLOUD_TASKS_QUEUE_PREFIX", "chatbots")
	cfg.CloudTasksWorkerURL = os.Getenv("CLOUD_TASKS_WORKER_URL")
	cfg.CloudTasksServiceAccount = os.Getenv("CLOUD_TASKS_SERVICE_ACCOUNT")

	cloudTasksMaxAttempts, err := getEnvInt32("CLOUD_TASKS_MAX_ATTEMPTS", 5)
	if err != nil {
		return Config{}, err
	}
	if cloudTasksMaxAttempts < 1 {
		return Config{}, fmt.Errorf("CLOUD_TASKS_MAX_ATTEMPTS must be greater than 0")
	}
	cfg.CloudTasksMaxAttempts = int(cloudTasksMaxAttempts)

	if cfg.QueueDriver == "cloudtasks" {
		for name, value := range map[string]string{
			"CLOUD_TASKS_PROJECT":         cfg.CloudTasksProject,
			"CLOUD_TASKS_LOCATION":        cfg.CloudTasksLocation,
			"CLOUD_TASKS_WORKER_URL":      cfg.CloudTasksWorkerURL,
			"CLOUD_TASKS_SERVICE_ACCOUNT": cfg.CloudTasksServiceAccount,
		} {
			if value == "" {
				return Config{}, fmt.Errorf("%s is required when QUEUE_DRIVER=cloudtasks", name)
			}
		}
	}

	visibilityMs, err := getEnvInt32("QUEUE_VISIBILITY_TIMEOUT_MS", 600_000)
	if err != nil {
		return Config{}, err
	}
	if visibilityMs < 1 {
		return Config{}, fmt.Errorf("QUEUE_VISIBILITY_TIMEOUT_MS must be greater than 0")
	}
	cfg.QueueVisibilityTimeout = time.Duration(visibilityMs) * time.Millisecond

	workerConcurrency, err := getEnvInt32("WORKER_CONCURRENCY", 4)
	if err != nil {
		return Config{}, err
	}
	if workerConcurrency < 1 {
		return Config{}, fmt.Errorf("WORKER_CONCURRENCY must be greater than 0")
	}
	cfg.WorkerConcurrency = int(workerConcurrency)

	pollMs, err := getEnvInt32("WORKER_POLL_INTERVAL_MS", 1_000)
	if err != nil {
		return Config{}, err
	}
	if pollMs < 1 {
		return Config{}, fmt.Errorf("WORKER_POLL_INTERVAL_MS must be greater than 0")
	}
	cfg.WorkerPollInterval = time.Duration(pollMs) * time.Millisecond

	chatStreamTimeoutMs, err := getEnvInt32("CHAT_STREAM_TIMEOUT_MS", 300_000)
	if err != nil {
		return Config{}, err
	}
	if chatStreamTimeoutMs < 1 {
		return Config{}, fmt.Errorf("CHAT_STREAM_TIMEOUT_MS must be greater than 0")
	}
	cfg.ChatStreamTimeout = time.Duration(chatStreamTimeoutMs) * time.Millisecond

	providerMaxRetries, err := getEnvInt32("CHAT_PROVIDER_MAX_RETRIES", 3)
	if err != nil {
		return Config{}, err
	}
	if providerMaxRetries < 1 {
		return Config{}, fmt.Errorf("CHAT_PROVIDER_MAX_RETRIES must be greater than 0")
	}
	cfg.ChatProviderMaxRetries = int(providerMaxRetries)

	toolConcurrency, err := getEnvInt32("CHAT_TOOL_CONCURRENCY", 4)
	if err != nil {
		return Config{}, err
	}
	if toolConcurrency < 1 {
		return Config{}, fmt.Errorf("CHAT_TOOL_CONCURRENCY must be greater than 0")
	}
	cfg.ChatToolConcurrency = int(toolConcurrency)

	historyBudget, err := getEnvInt32("CHAT_HISTORY_TOKEN_BUDGET", 100_000)
	if err != nil {
		return Config{}, err
	}
	if historyBudget < 1 {
		return Config{}, fmt.Errorf("CHAT_HISTORY_TOKEN_BUDGET must be greater than 0")
	}
	cfg.ChatHistoryTokenBudget = int(historyBudget)

	cfg.AuthMode = getEnv("AUTH_MODE", "disabled")
	switch cfg.AuthMode {
	case "disabled", "required":
	default:
		return Config{}, fmt.Errorf("AUTH_MODE must be disabled or required")
	}

	switch openSignup := getEnv("AUTH_ALLOW_OPEN_SIGNUP", "false"); openSignup {
	case "true":
		cfg.AuthAllowOpenSignup = true
	case "false":
		cfg.AuthAllowOpenSignup = false
	default:
		return Config{}, fmt.Errorf("AUTH_ALLOW_OPEN_SIGNUP must be true or false")
	}

	// Only honor X-Forwarded-For when a trusted reverse proxy sets it;
	// otherwise clients can spoof rate-limit keys and audit IPs.
	switch trustProxy := getEnv("TRUST_PROXY_HEADERS", "false"); trustProxy {
	case "true":
		cfg.TrustProxyHeaders = true
	case "false":
		cfg.TrustProxyHeaders = false
	default:
		return Config{}, fmt.Errorf("TRUST_PROXY_HEADERS must be true or false")
	}

	if origins := os.Getenv("CORS_ALLOWED_ORIGINS"); origins != "" {
		for _, origin := range strings.Split(origins, ",") {
			origin = strings.TrimSpace(origin)
			if origin != "" {
				cfg.CORSAllowedOrigins = append(cfg.CORSAllowedOrigins, origin)
			}
		}
	}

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
