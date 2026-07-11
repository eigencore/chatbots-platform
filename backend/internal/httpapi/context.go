package httpapi

import "net/http"

const defaultWorkspaceID = "default"

func workspaceID(r *http.Request) string {
	if value := r.Header.Get("X-Workspace-ID"); value != "" {
		return value
	}
	if value := r.URL.Query().Get("workspace_id"); value != "" {
		return value
	}
	return defaultWorkspaceID
}
