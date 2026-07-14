# CRM API Debugger TODO

Goal: Turn this web extension into a CRM-focused API debugging tool that helps isolate real failing endpoints from noisy traffic.

## Phase 1 - MVP (Error Hunting)

- [ ] Capture network requests from the active tab only.
- [ ] Add request type filter toggle: XHR and fetch only.
- [ ] Add status filter presets: 4xx only, 5xx only, 4xx and 5xx.
- [ ] Add domain include filter and domain exclude filter.
- [ ] Add quick hide list for common telemetry hosts.
- [ ] Add endpoint search by URL substring.
- [ ] Add method filter: GET, POST, PUT, PATCH, DELETE.
- [ ] Show a dedicated Errors view with only failed requests.
- [ ] Show core columns: time, method, URL, status, duration, size.
- [ ] Add clear session button.
- [ ] Add pause and resume capture toggle.

## Phase 2 - Endpoint Intelligence

- [ ] Normalize endpoint paths by replacing IDs and GUIDs with placeholders.
- [ ] Group requests by normalized endpoint + method.
- [ ] Show per-endpoint counts: total, success, fail.
- [ ] Show per-endpoint fail rate percentage.
- [ ] Show latest error message per endpoint.
- [ ] Add sort options: most failures, highest fail rate, slowest average.
- [ ] Add latency buckets: <200ms, 200-1000ms, >1000ms.
- [ ] Add retry detector for repeated same endpoint calls.

## Phase 3 - CRM Workflow Debugging

- [ ] Add action markers: Start Trace and Stop Trace.
- [ ] Save a trace window with label (example: Save Opportunity).
- [ ] Show only requests within selected trace window.
- [ ] Add comparison view for two traces of the same action.
- [ ] Highlight endpoint status differences between traces.
- [ ] Highlight response time regressions between traces.

## Phase 4 - Noise Reduction and Focus

- [ ] Add one-click preset: CRM Error Hunt.
- [ ] Add one-click preset: Auth and Token Failures.
- [ ] Add one-click preset: Performance Slow Calls.
- [ ] Add custom rule builder for hide and show conditions.
- [ ] Add pinned endpoints list to keep important APIs visible.
- [ ] Add mute rule for repetitive successful calls.

## Phase 5 - Export and Sharing

- [ ] Export filtered results to JSON.
- [ ] Export filtered results to CSV.
- [ ] Include session metadata: URL, timestamp, filters, user label.
- [ ] Add privacy-safe export mode with redaction.
- [ ] Add copy as incident summary for ticket systems.

## Phase 6 - UX and Reliability

- [ ] Add max memory guard for long capture sessions.
- [ ] Add session auto-prune policy for old entries.
- [ ] Add keyboard shortcuts for filter presets.
- [ ] Add dark and light readable tables for dense data.
- [ ] Add empty-state hints when filters hide everything.
- [ ] Add diagnostics banner when capture permission is blocked.

## Acceptance Criteria

- [ ] Can isolate failing CRM endpoints in under 30 seconds on noisy pages.
- [ ] Can identify top 3 failing endpoints by count and fail rate quickly.
- [ ] Can create and export a reproducible trace for backend handoff.
- [ ] Can hide telemetry noise without losing important CRM API calls.

## Immediate Build Order

- [ ] Build request capture + Errors view first.
- [ ] Add status and domain filters second.
- [ ] Add endpoint grouping and fail-rate stats third.
- [ ] Add trace markers fourth.
- [ ] Add export and redaction fifth.
