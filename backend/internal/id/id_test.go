package id

import "testing"

func TestSlug(t *testing.T) {
	got := Slug("Invoice Extraction OCR!")
	want := "invoice-extraction-ocr"
	if got != want {
		t.Fatalf("Slug() = %q, want %q", got, want)
	}
}

func TestNewWithPrefix(t *testing.T) {
	got, err := New("agent")
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	if len(got) <= len("agent_") || got[:len("agent_")] != "agent_" {
		t.Fatalf("New() = %q, want agent_ prefix", got)
	}
}
