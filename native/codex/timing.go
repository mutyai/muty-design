package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"os/exec"
	"strings"
	"time"
)

// Only numeric milestones and fixed transport signals leave the connector.
// exec emits completed items, so answerMs is not a first-token measurement.
type codexTiming struct {
	ProcessMs      int64   `json:"processMs"`
	TurnMs         *int64  `json:"turnMs,omitempty"`
	AnswerMs       *int64  `json:"answerMs,omitempty"`
	CompletedMs    *int64  `json:"completedMs,omitempty"`
	SearchEvents   int     `json:"completedSearches"`
	ReconnectMs    []int64 `json:"reconnectMs,omitempty"`
	TimeoutRetries int     `json:"timeoutRetries"`
	FallbackMs     *int64  `json:"fallbackMs,omitempty"`
}

func (t *codexTiming) observe(line []byte, ms int64) {
	var event struct {
		Type    string
		Message string
		Item    struct{ Type, Message string }
	}
	if json.Unmarshal(line, &event) != nil {
		return
	}
	if event.Type == "item.completed" && event.Item.Type == "error" {
		event.Type, event.Message = "error", event.Item.Message
	}
	switch event.Type {
	case "turn.started":
		if t.TurnMs == nil {
			t.TurnMs = &ms
		}
	case "item.completed":
		switch event.Item.Type {
		case "agent_message":
			if t.AnswerMs == nil {
				t.AnswerMs = &ms
			}
		case "web_search":
			t.SearchEvents++
		}
	case "turn.completed":
		t.CompletedMs = &ms
	case "error", "warning":
		msg := strings.ToLower(event.Message)
		if strings.HasPrefix(msg, "reconnecting") {
			if len(t.ReconnectMs) < 16 {
				t.ReconnectMs = append(t.ReconnectMs, ms)
			}
			if strings.Contains(msg, "timed out") {
				t.TimeoutRetries++
			}
		}
		if strings.Contains(msg, "websocket") && strings.Contains(msg, "https") && t.FallbackMs == nil {
			t.FallbackMs = &ms
		}
	}
}

func runTimedCodex(cmd *exec.Cmd) (*codexTiming, error) {
	start := time.Now()
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	reader := bufio.NewReaderSize(out, 64*1024)
	t := &codexTiming{}
	// Keep draining even if a future CLI emits a very large or unknown item.
	skip := false
	for {
		line, err := reader.ReadSlice('\n')
		if errors.Is(err, bufio.ErrBufferFull) {
			skip = true
			continue
		}
		if !skip && len(line) > 0 {
			t.observe(line, time.Since(start).Milliseconds())
		}
		skip = false
		if err != nil {
			_ = out.Close()
			break
		}
	}
	err = cmd.Wait()
	t.ProcessMs = time.Since(start).Milliseconds()
	return t, err
}
