package queue

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"cloud.google.com/go/cloudtasks/apiv2/cloudtaskspb"
	"github.com/googleapis/gax-go/v2"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type fakeRecorder struct {
	tasks []Task
	err   error
}

func (f *fakeRecorder) Record(_ context.Context, task Task) error {
	if f.err != nil {
		return f.err
	}
	f.tasks = append(f.tasks, task)
	return nil
}

type fakeCreator struct {
	requests []*cloudtaskspb.CreateTaskRequest
	err      error
}

func (f *fakeCreator) CreateTask(_ context.Context, req *cloudtaskspb.CreateTaskRequest, _ ...gax.CallOption) (*cloudtaskspb.Task, error) {
	f.requests = append(f.requests, req)
	if f.err != nil {
		return nil, f.err
	}
	return &cloudtaskspb.Task{Name: req.Task.GetName()}, nil
}

func testConfig() CloudTasksConfig {
	return CloudTasksConfig{
		Project:        "test-project",
		Location:       "us-central1",
		QueuePrefix:    "chatbots",
		WorkerURL:      "https://worker.example.com",
		ServiceAccount: "tasks@test-project.iam.gserviceaccount.com",
	}
}

func TestQueueID(t *testing.T) {
	tests := []struct {
		kind string
		want string
	}{
		{"kb.ingest_document", "chatbots-kb-ingest-document"},
		{"kb.reembed", "chatbots-kb-reembed"},
		{"ocr.run", "chatbots-ocr-run"},
	}
	for _, tt := range tests {
		t.Run(tt.kind, func(t *testing.T) {
			if got := QueueID("chatbots", tt.kind); got != tt.want {
				t.Fatalf("QueueID() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestCloudTasksEnqueue(t *testing.T) {
	recorder := &fakeRecorder{}
	creator := &fakeCreator{}
	client, err := NewCloudTasksClientWithCreator(recorder, creator, testConfig())
	if err != nil {
		t.Fatalf("NewCloudTasksClientWithCreator() error = %v", err)
	}

	task := Task{ID: "task_abc", Kind: "ocr.run", WorkspaceID: "ws_1", PayloadJSON: []byte(`{"runId":"run_1"}`)}
	if err := client.Enqueue(context.Background(), task); err != nil {
		t.Fatalf("Enqueue() error = %v", err)
	}

	if len(recorder.tasks) != 1 {
		t.Fatalf("recorded %d tasks, want 1", len(recorder.tasks))
	}
	if recorder.tasks[0].MaxAttempts != 5 {
		t.Fatalf("recorded MaxAttempts = %d, want default 5", recorder.tasks[0].MaxAttempts)
	}

	if len(creator.requests) != 1 {
		t.Fatalf("created %d cloud tasks, want 1", len(creator.requests))
	}
	req := creator.requests[0]
	wantParent := "projects/test-project/locations/us-central1/queues/chatbots-ocr-run"
	if req.Parent != wantParent {
		t.Fatalf("Parent = %q, want %q", req.Parent, wantParent)
	}
	if got, want := req.Task.GetName(), wantParent+"/tasks/task_abc"; got != want {
		t.Fatalf("task name = %q, want %q", got, want)
	}

	httpReq := req.Task.GetHttpRequest()
	if httpReq == nil {
		t.Fatal("task has no HTTP request target")
	}
	if got, want := httpReq.GetUrl(), "https://worker.example.com"+PushPath; got != want {
		t.Fatalf("url = %q, want %q", got, want)
	}
	if httpReq.GetHttpMethod() != cloudtaskspb.HttpMethod_POST {
		t.Fatalf("method = %v, want POST", httpReq.GetHttpMethod())
	}

	oidc := httpReq.GetOidcToken()
	if oidc == nil {
		t.Fatal("task has no OIDC token")
	}
	if oidc.GetServiceAccountEmail() != "tasks@test-project.iam.gserviceaccount.com" {
		t.Fatalf("service account = %q", oidc.GetServiceAccountEmail())
	}
	if oidc.GetAudience() != "https://worker.example.com" {
		t.Fatalf("audience = %q", oidc.GetAudience())
	}

	var payload PushPayload
	if err := json.Unmarshal(httpReq.GetBody(), &payload); err != nil {
		t.Fatalf("body is not valid JSON: %v", err)
	}
	if payload.TaskID != "task_abc" || payload.Kind != "ocr.run" {
		t.Fatalf("payload = %+v", payload)
	}
}

func TestCloudTasksEnqueueGeneratesIDAndDefaults(t *testing.T) {
	recorder := &fakeRecorder{}
	creator := &fakeCreator{}
	client, err := NewCloudTasksClientWithCreator(recorder, creator, testConfig())
	if err != nil {
		t.Fatalf("NewCloudTasksClientWithCreator() error = %v", err)
	}

	if err := client.Enqueue(context.Background(), Task{Kind: "kb.reembed"}); err != nil {
		t.Fatalf("Enqueue() error = %v", err)
	}
	recorded := recorder.tasks[0]
	if recorded.ID == "" {
		t.Fatal("Enqueue did not generate a task ID")
	}
	if string(recorded.PayloadJSON) != `{}` {
		t.Fatalf("payload = %s, want {}", recorded.PayloadJSON)
	}
	var payload PushPayload
	if err := json.Unmarshal(creator.requests[0].Task.GetHttpRequest().GetBody(), &payload); err != nil {
		t.Fatalf("body: %v", err)
	}
	if payload.TaskID != recorded.ID {
		t.Fatalf("dispatched task ID %q != recorded %q", payload.TaskID, recorded.ID)
	}
}

func TestCloudTasksEnqueueRequiresKind(t *testing.T) {
	client, err := NewCloudTasksClientWithCreator(&fakeRecorder{}, &fakeCreator{}, testConfig())
	if err != nil {
		t.Fatalf("NewCloudTasksClientWithCreator() error = %v", err)
	}
	if err := client.Enqueue(context.Background(), Task{}); err == nil {
		t.Fatal("Enqueue() with no kind should fail")
	}
}

func TestCloudTasksEnqueueAlreadyExistsIsSuccess(t *testing.T) {
	creator := &fakeCreator{err: status.Error(codes.AlreadyExists, "task exists")}
	client, err := NewCloudTasksClientWithCreator(&fakeRecorder{}, creator, testConfig())
	if err != nil {
		t.Fatalf("NewCloudTasksClientWithCreator() error = %v", err)
	}
	if err := client.Enqueue(context.Background(), Task{ID: "task_dup", Kind: "ocr.run"}); err != nil {
		t.Fatalf("Enqueue() on AlreadyExists = %v, want nil (dedupe)", err)
	}
}

func TestCloudTasksEnqueueCreateFailurePropagates(t *testing.T) {
	creator := &fakeCreator{err: status.Error(codes.PermissionDenied, "nope")}
	client, err := NewCloudTasksClientWithCreator(&fakeRecorder{}, creator, testConfig())
	if err != nil {
		t.Fatalf("NewCloudTasksClientWithCreator() error = %v", err)
	}
	if err := client.Enqueue(context.Background(), Task{ID: "task_x", Kind: "ocr.run"}); err == nil {
		t.Fatal("Enqueue() should propagate CreateTask failure")
	}
}

func TestCloudTasksEnqueueRecordFailureSkipsDispatch(t *testing.T) {
	creator := &fakeCreator{}
	recorder := &fakeRecorder{err: errors.New("db down")}
	client, err := NewCloudTasksClientWithCreator(recorder, creator, testConfig())
	if err != nil {
		t.Fatalf("NewCloudTasksClientWithCreator() error = %v", err)
	}
	if err := client.Enqueue(context.Background(), Task{ID: "task_y", Kind: "ocr.run"}); err == nil {
		t.Fatal("Enqueue() should fail when the DB record fails")
	}
	if len(creator.requests) != 0 {
		t.Fatal("no cloud task must be created when the DB record fails")
	}
}

func TestCloudTasksConfigValidation(t *testing.T) {
	cfg := testConfig()
	cfg.Project = ""
	if _, err := NewCloudTasksClientWithCreator(&fakeRecorder{}, &fakeCreator{}, cfg); err == nil {
		t.Fatal("missing project should fail")
	}
}
