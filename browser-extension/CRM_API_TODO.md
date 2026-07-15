# Endpointly TODO

Goal: Turn this web extension into a CRM-focused API debugging tool that helps isolate real failing endpoints from noisy traffic.

Status snapshot updated: 2026-07-14

## Phase 1 - MVP (Error Hunting)

- [x] Capture network requests scoped by active tab in popup views.
- [x] Add request type filter toggle: XHR and fetch only.
- [x] Add status filter presets: 4xx only, 5xx only, 4xx and 5xx.
- [x] Add domain include filter and domain exclude filter.
- [x] Add quick hide list for common telemetry hosts.
- [x] Add endpoint search by URL substring.
- [x] Add method filter: GET, POST, PUT, PATCH, DELETE.
- [x] Show Errors filter with only failed requests.
- [ ] Show core columns: time, method, URL, status, duration, size.
- [x] Add clear session button.
- [x] Add pause and resume capture toggle.

## Phase 2 - Endpoint Intelligence

- [x] Normalize endpoint paths by replacing IDs and GUIDs with placeholders.
- [x] Group requests by normalized endpoint + method.
- [ ] Show per-endpoint counts: total, success, fail.
- [x] Show per-endpoint fail rate percentage.
- [ ] Show latest error message per endpoint.
- [x] Add sort options: most failures, highest fail rate, slowest average.
- [ ] Add latency buckets: <200ms, 200-1000ms, >1000ms.
- [ ] Add retry detector for repeated same endpoint calls.

## Phase 3 - CRM Workflow Debugging

- [x] Add action markers: Start Trace and Stop Trace.
- [x] Save a trace window with label (example: Save Opportunity).
- [x] Show only requests within selected trace window.
- [ ] Add comparison view for two traces of the same action.
- [ ] Highlight endpoint status differences between traces.
- [ ] Highlight response time regressions between traces.

## Phase 4 - Noise Reduction and Focus

- [ ] Add one-click preset: CRM Error Hunt.
- [ ] Add one-click preset: Auth and Token Failures.
- [ ] Add one-click preset: Performance Slow Calls.
- [ ] Add custom rule builder for hide and show conditions.
- [x] Add pinned endpoints list to keep important APIs visible.
- [ ] Add mute rule for repetitive successful calls.

## Phase 5 - Export and Sharing

- [x] Export filtered results to JSON.
- [x] Export filtered results to CSV.
- [ ] Include session metadata: URL, timestamp, filters, user label.
- [ ] Add privacy-safe export mode with redaction.
- [ ] Add copy as incident summary for ticket systems.

## Phase 6 - UX and Reliability

- [x] Add max memory guard for long capture sessions.
- [ ] Add session auto-prune policy for old entries.
- [ ] Add keyboard shortcuts for filter presets.
- [ ] Add dark and light readable tables for dense data.
- [x] Add empty-state hints when filters hide everything.
- [ ] Add diagnostics banner when capture permission is blocked.

## Added Beyond Original Plan

- [x] Add Flow Trace tab grouped by session UUID with per-step drilldown.
- [x] Add Console Logs tab with refresh and clear controls.

## Acceptance Criteria

- [ ] Can isolate failing CRM endpoints in under 30 seconds on noisy pages.
- [ ] Can identify top 3 failing endpoints by count and fail rate quickly.
- [ ] Can create and export a reproducible trace for backend handoff.
- [ ] Can hide telemetry noise without losing important CRM API calls.

## Immediate Build Order

- [x] Build request capture + Errors view first.
- [x] Add status and domain filters second.
- [x] Add endpoint grouping and fail-rate stats third.
- [x] Add trace markers fourth.
- [ ] Add export and redaction fifth.
