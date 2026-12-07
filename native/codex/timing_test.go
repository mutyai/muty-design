package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestCodexOutlineTiming(t *testing.T) {
	var timing codexTiming
	events := []string{
		`{"type":"turn.started"}`,
		`{"type":"error","message":"Reconnecting... 2/5 (request timed out)"}`,
		`{"type":"item.completed","item":{"type":"error","message":"Falling back from WebSockets to HTTPS transport. private detail"}}`,
		`{"type":"item.started","item":{"type":"web_search","query":"private question"}}`,
		`{"type":"item.completed","item":{"type":"web_search","query":"private question"}}`,
		`{"type":"item.completed","item":{"type":"agent_message","text":"private answer"}}`,
		`{"type":"turn.completed"}`,
	}
	for i, event := range events {
		timing.observe([]byte(event), int64(i*100))
	}
	if timing.TurnMs == nil || *timing.TurnMs != 0 || timing.AnswerMs == nil || *timing.AnswerMs != 500 ||
		timing.CompletedMs == nil || *timing.CompletedMs != 600 || timing.FallbackMs == nil || *timing.FallbackMs != 200 ||
		timing.TimeoutRetries != 1 || timing.SearchEvents != 1 || len(timing.ReconnectMs) != 1 || timing.ReconnectMs[0] != 100 {
		t.Fatalf("unexpected timing: %+v", timing)
	}
	encoded, err := json.Marshal(timing)
	if err != nil || strings.Contains(string(encoded), "private") {
		t.Fatal("unexpected timing payload")
	}
}
