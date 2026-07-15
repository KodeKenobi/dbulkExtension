const el = {
  translateBtn: document.getElementById("translateBtn"),
  translateStatus: document.getElementById("translateStatus"),
  tabHost: document.getElementById("tabHost"),
  detachBtn: document.getElementById("detachBtn"),
  statusPreset: document.getElementById("statusPreset"),
  methodFilter: document.getElementById("methodFilter"),
  domainInclude: document.getElementById("domainInclude"),
  domainExclude: document.getElementById("domainExclude"),
  search: document.getElementById("search"),
  limit: document.getElementById("limit"),
  refreshBtn: document.getElementById("refreshBtn"),
  pauseBtn: document.getElementById("pauseBtn"),
  xhrFetchOnlyBtn: document.getElementById("xhrFetchOnlyBtn"),
  telemetryPresetBtn: document.getElementById("telemetryPresetBtn"),
  businessTrafficBtn: document.getElementById("businessTrafficBtn"),
  clearBusinessBtn: document.getElementById("clearBusinessBtn"),
  preset404Btn: document.getElementById("preset404Btn"),
  preset5xxBtn: document.getElementById("preset5xxBtn"),
  presetErrorsBtn: document.getElementById("presetErrorsBtn"),
  exportJsonBtn: document.getElementById("exportJsonBtn"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  clearBtn: document.getElementById("clearBtn"),
  traceLabelInput: document.getElementById("traceLabelInput"),
  traceStartBtn: document.getElementById("traceStartBtn"),
  traceStopBtn: document.getElementById("traceStopBtn"),
  traceWindowFilter: document.getElementById("traceWindowFilter"),
  traceStateText: document.getElementById("traceStateText"),
  settingsBtn: document.getElementById("settingsBtn"),
  settingsBtnApi: document.getElementById("settingsBtnApi"),
  summary: document.getElementById("summary"),
  searchHitsPanel: document.getElementById("searchHitsPanel"),
  searchHitsTitle: document.getElementById("searchHitsTitle"),
  searchHitsRows: document.getElementById("searchHitsRows"),
  focusText: document.getElementById("focusText"),
  clearFocusBtn: document.getElementById("clearFocusBtn"),
  pinnedWrap: document.getElementById("pinnedWrap"),
  groupRows: document.getElementById("groupRows"),
  groupEmptyState: document.getElementById("groupEmptyState"),
  groupSort: document.getElementById("groupSort"),
  rows: document.getElementById("rows"),
  emptyState: document.getElementById("emptyState"),
  detailsPanel: document.getElementById("detailsPanel"),
  detailsTitle: document.getElementById("detailsTitle"),
  detailsEndpoint: document.getElementById("detailsEndpoint"),
  detailsUrl: document.getElementById("detailsUrl"),
  detailsMethod: document.getElementById("detailsMethod"),
  detailsStatus: document.getElementById("detailsStatus"),
  detailsInitiator: document.getElementById("detailsInitiator"),
  detailsTime: document.getElementById("detailsTime"),
  detailsRequestHeaders: document.getElementById("detailsRequestHeaders"),
  detailsResponseHeaders: document.getElementById("detailsResponseHeaders"),
  detailsRequestBody: document.getElementById("detailsRequestBody"),
  detailsResponseBody: document.getElementById("detailsResponseBody"),
  detailsJson: document.getElementById("detailsJson"),
  copyDetailsBtn: document.getElementById("copyDetailsBtn"),
  closeDetailsBtn: document.getElementById("closeDetailsBtn"),
  tabDebuggerBtn: document.getElementById("tabDebuggerBtn"),
  tabFlowTraceBtn: document.getElementById("tabFlowTraceBtn"),
  tabConsoleLogsBtn: document.getElementById("tabConsoleLogsBtn"),
  debuggerSection: document.getElementById("debuggerSection"),
  debuggerTableSection: document.getElementById("debuggerTableSection"),
  flowTraceSection: document.getElementById("flowTraceSection"),
  consoleLogsSection: document.getElementById("consoleLogsSection"),
  flowSummary: document.getElementById("flowSummary"),
  flowSessionsList: document.getElementById("flowSessionsList"),
  refreshFlowBtn: document.getElementById("refreshFlowBtn"),
  consoleSummary: document.getElementById("consoleSummary"),
  refreshConsoleBtn: document.getElementById("refreshConsoleBtn"),
  clearConsoleBtn: document.getElementById("clearConsoleBtn"),
  consoleRows: document.getElementById("consoleRows"),
  consoleEmptyState: document.getElementById("consoleEmptyState"),
};

let activeTabId = null;
let autoRefreshTimer = null;
let lastRenderedEvents = [];
let selectedEvent = null;
let selectedEventId = "";
let activeTab = "debugger";
const expandedSessions = new Set();
let selectedFlowStep = null;
let traceWindows = [];
let activeTraceId = "";

// Detect if we are running as a detached standalone window.
const IS_DETACHED =
  new URLSearchParams(window.location.search).get("detached") === "1";

if (IS_DETACHED) {
  document.body.classList.add("detached");
  document.title = "Endpointly";
  if (el.detachBtn) {
    el.detachBtn.style.display = "none";
  }
}

let state = {
  capturePaused: false,
  uiState: {
    xhrFetchOnly: true,
    statusPreset: "all",
    statusExact: "",
    endpointFocus: "",
    pinnedEndpoints: [],
    businessTrafficOnly: false,
    method: "ALL",
    search: "",
    domainInclude: "",
    domainExclude: "",
    groupSort: "failures",
    traceWindowId: "",
    limit: 200,
  },
};

void init();

async function init() {
  // In detached mode, find the tab that is currently active in the last focused window
  // (not this extension window).
  if (IS_DETACHED) {
    const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
    const normalWindow =
      windows.find((w) => w.focused) || windows[windows.length - 1];
    if (normalWindow) {
      const [tab] = await chrome.tabs.query({
        active: true,
        windowId: normalWindow.id,
      });
      activeTabId = tab?.id ?? null;
      el.tabHost.textContent = safeHost(tab?.url || "");
    }
  } else {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    activeTabId = tab?.id ?? null;
    el.tabHost.textContent = safeHost(tab?.url || "");
  }

  const stateResp = await chrome.runtime.sendMessage({ type: "api:get-state" });
  if (stateResp?.ok) {
    state = stateResp.state;
  }

  applyStateToControls();
  wireEvents();
  await refreshTraceState();
  await refresh();

  if (IS_DETACHED) {
    startAutoRefresh();
  }
}

function wireEvents() {
  if (el.detachBtn) {
    el.detachBtn.addEventListener("click", () => {
      const url = chrome.runtime.getURL("popup.html") + "?detached=1";
      chrome.windows.create({
        url,
        type: "popup",
        width: 1100,
        height: 700,
      });
    });
  }

  el.translateBtn.addEventListener("click", async () => {
    if (activeTabId === null) {
      el.translateStatus.textContent = "No active tab.";
      return;
    }

    el.translateStatus.textContent = "Translating...";
    try {
      const response = await chrome.tabs.sendMessage(activeTabId, {
        type: "translate-now",
      });

      if (!response?.ok) {
        el.translateStatus.textContent = `Error: ${response?.error || "Translation failed"}`;
        return;
      }

      if (response.status === "translated") {
        el.translateStatus.textContent = `Translated ${response.applied || 0} items.`;
      } else {
        el.translateStatus.textContent =
          response.message || "No translation changes.";
      }
    } catch (error) {
      el.translateStatus.textContent = `Error: ${error?.message || "Could not reach page script"}`;
    }
  });

  el.refreshBtn.addEventListener("click", async () => {
    if (activeTabId === null) {
      await refresh();
      return;
    }

    try {
      await chrome.tabs.reload(activeTabId);
      // Give the tab a moment to begin issuing new network requests.
      setTimeout(() => {
        void refresh();
      }, 700);
    } catch {
      await refresh();
    }
  });

  const openSettings = () => {
    chrome.runtime.openOptionsPage();
  };
  if (el.settingsBtn) {
    el.settingsBtn.addEventListener("click", openSettings);
  }
  if (el.settingsBtnApi) {
    el.settingsBtnApi.addEventListener("click", openSettings);
  }

  el.rows.addEventListener("click", (event) => {
    const target =
      event.target instanceof HTMLElement
        ? event.target
        : event.target && event.target.parentElement instanceof HTMLElement
          ? event.target.parentElement
          : null;
    if (!target) {
      return;
    }

    const row = target.closest("tr[data-event-id]");
    if (!row) {
      return;
    }

    const eventId = row.getAttribute("data-event-id");
    if (!eventId) {
      return;
    }

    const request = lastRenderedEvents.find((item) => item.id === eventId);
    if (!request) {
      return;
    }

    showDetails(request, { scrollPanel: true, scrollRow: false });
  });

  // Keyboard navigation for fast request triage.
  document.addEventListener("keydown", onGlobalKeydown);

  el.groupRows.addEventListener("click", async (event) => {
    const target =
      event.target instanceof HTMLElement
        ? event.target
        : event.target && event.target.parentElement instanceof HTMLElement
          ? event.target.parentElement
          : null;
    if (!target) {
      return;
    }

    const endpointCell = target.closest("[data-focus-endpoint-cell]");
    if (endpointCell instanceof HTMLElement) {
      const endpoint =
        endpointCell.getAttribute("data-focus-endpoint-cell") || "";
      const method = endpointCell.getAttribute("data-focus-method") || "ALL";
      await setEndpointFocus(endpoint, method);
      return;
    }

    const focusBtn = target.closest("button[data-focus-endpoint]");
    if (focusBtn instanceof HTMLElement) {
      const endpoint = focusBtn.getAttribute("data-focus-endpoint") || "";
      const method = focusBtn.getAttribute("data-focus-method") || "ALL";
      await setEndpointFocus(endpoint, method);
      return;
    }

    const pinBtn = target.closest("button[data-pin-endpoint]");
    if (pinBtn instanceof HTMLElement) {
      const endpoint = pinBtn.getAttribute("data-pin-endpoint") || "";
      await togglePinnedEndpoint(endpoint);
    }
  });

  el.searchHitsRows.addEventListener("click", (event) => {
    const target =
      event.target instanceof HTMLElement
        ? event.target
        : event.target && event.target.parentElement instanceof HTMLElement
          ? event.target.parentElement
          : null;
    if (!target) {
      return;
    }

    const openBtn = target.closest("button[data-open-event-id]");
    if (!(openBtn instanceof HTMLElement)) {
      return;
    }

    const eventId = openBtn.getAttribute("data-open-event-id") || "";
    const match = lastRenderedEvents.find((item) => item.id === eventId);
    if (!match) {
      return;
    }

    showDetails(match, { scrollPanel: true, scrollRow: true });
  });

  el.pinnedWrap.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const chip = target.closest("button[data-endpoint-chip]");
    if (!(chip instanceof HTMLElement)) {
      return;
    }

    const endpoint = chip.getAttribute("data-endpoint-chip") || "";
    await setEndpointFocus(endpoint);
  });

  el.clearFocusBtn.addEventListener("click", async () => {
    await setEndpointFocus("");
  });

  el.closeDetailsBtn.addEventListener("click", () => {
    hideDetails();
  });

  el.copyDetailsBtn.addEventListener("click", async () => {
    if (!selectedEvent) {
      return;
    }

    const payload = JSON.stringify(selectedEvent, null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      el.detailsTitle.textContent = "Request details (copied)";
      setTimeout(() => {
        if (selectedEvent) {
          el.detailsTitle.textContent = `${selectedEvent.method} ${selectedEvent.statusCode || "-"}`;
        }
      }, 1100);
    } catch {
      el.detailsJson.textContent = payload;
      el.detailsTitle.textContent =
        "Request details (copy failed, selected below)";
    }
  });

  el.pauseBtn.addEventListener("click", async () => {
    const nextPaused = !state.capturePaused;
    const resp = await chrome.runtime.sendMessage({
      type: "api:set-paused",
      paused: nextPaused,
    });
    if (resp?.ok) {
      state.capturePaused = resp.capturePaused;
      updatePauseButton();
      await refresh();
    }
  });

  el.clearBtn.addEventListener("click", async () => {
    if (activeTabId === null) {
      return;
    }
    await chrome.runtime.sendMessage({
      type: "api:clear-events",
      tabId: activeTabId,
    });
    await refresh();
  });

  if (el.traceStartBtn) {
    el.traceStartBtn.addEventListener("click", async () => {
      if (activeTabId === null) {
        return;
      }
      const label = String(el.traceLabelInput?.value || "").trim();
      await chrome.runtime.sendMessage({
        type: "api:start-trace",
        tabId: activeTabId,
        label,
      });
      if (el.traceLabelInput) {
        el.traceLabelInput.value = "";
      }
      await refreshTraceState();
      await refresh();
    });
  }

  if (el.traceStopBtn) {
    el.traceStopBtn.addEventListener("click", async () => {
      if (activeTabId === null) {
        return;
      }
      await chrome.runtime.sendMessage({
        type: "api:stop-trace",
        tabId: activeTabId,
      });
      await refreshTraceState();
      await refresh();
    });
  }

  if (el.traceWindowFilter) {
    el.traceWindowFilter.addEventListener("change", async () => {
      state.uiState.traceWindowId = el.traceWindowFilter.value || "";
      await saveUiState();
      await refresh();
    });
  }

  el.xhrFetchOnlyBtn.addEventListener("click", async () => {
    state.uiState.xhrFetchOnly = !state.uiState.xhrFetchOnly;
    await saveUiState();
    applyStateToControls();
    await refresh();
  });

  el.telemetryPresetBtn.addEventListener("click", async () => {
    const existing = String(state.uiState.domainExclude || "");
    const add = [
      "browser.pipe.aria.microsoft.com",
      "eu-mobile.events.data.microsoft.com",
      "onecollector",
      "applicationinsights",
      "collector",
      "telemetry",
    ];
    const merged = mergeTerms(existing, add.join(","));
    state.uiState.domainExclude = merged;
    await saveUiState();
    applyStateToControls();
    await refresh();
  });

  el.businessTrafficBtn.addEventListener("click", async () => {
    state.uiState.businessTrafficOnly = !state.uiState.businessTrafficOnly;
    state.uiState.xhrFetchOnly = true;

    await saveUiState();
    applyStateToControls();
    await refresh();
  });

  el.clearBusinessBtn.addEventListener("click", async () => {
    state.uiState.businessTrafficOnly = false;
    await saveUiState();
    applyStateToControls();
    await refresh();
  });

  el.preset404Btn.addEventListener("click", async () => {
    await applyStatusPreset("4xx", "", "404");
  });

  el.preset5xxBtn.addEventListener("click", async () => {
    await applyStatusPreset("5xx", "", "");
  });

  el.presetErrorsBtn.addEventListener("click", async () => {
    await applyStatusPreset("errors", "", "");
  });

  el.exportJsonBtn.addEventListener("click", async () => {
    await exportFiltered("json");
  });

  el.exportCsvBtn.addEventListener("click", async () => {
    await exportFiltered("csv");
  });

  const inputs = [
    el.statusPreset,
    el.methodFilter,
    el.domainInclude,
    el.domainExclude,
    el.groupSort,
    el.search,
    el.limit,
  ];

  for (const input of inputs) {
    input.addEventListener("change", onControlsChanged);
  }

  el.search.addEventListener("input", debounce(onControlsChanged, 250));

  el.tabDebuggerBtn.addEventListener("click", () => switchTab("debugger"));
  el.tabFlowTraceBtn.addEventListener("click", () => switchTab("flow-trace"));
  if (el.tabConsoleLogsBtn) {
    el.tabConsoleLogsBtn.addEventListener("click", () =>
      switchTab("console-logs"),
    );
  }

  if (el.refreshFlowBtn) {
    el.refreshFlowBtn.addEventListener("click", () => {
      void refreshFlowTrace();
    });
  }

  if (el.refreshConsoleBtn) {
    el.refreshConsoleBtn.addEventListener("click", () => {
      void refreshConsoleLogs();
    });
  }

  if (el.clearConsoleBtn) {
    el.clearConsoleBtn.addEventListener("click", async () => {
      await chrome.runtime.sendMessage({
        type: "api:clear-console-logs",
        tabId: activeTabId,
      });
      await refreshConsoleLogs();
    });
  }

  el.flowSessionsList.addEventListener("click", async (event) => {
    const target =
      event.target instanceof HTMLElement
        ? event.target
        : event.target && event.target.parentElement instanceof HTMLElement
          ? event.target.parentElement
          : null;
    if (!target) {
      return;
    }

    const toggleEl = target.closest("[data-toggle-session]");
    if (toggleEl instanceof HTMLElement) {
      const sessionId = toggleEl.getAttribute("data-toggle-session") || "";
      if (expandedSessions.has(sessionId)) {
        expandedSessions.delete(sessionId);
        selectedFlowStep = null;
      } else {
        expandedSessions.add(sessionId);
      }
      await refreshFlowTrace();
      return;
    }

    const stepEl = target.closest("[data-flow-step]");
    if (stepEl instanceof HTMLElement) {
      const sessionId = stepEl.getAttribute("data-flow-step") || "";
      const stepIndex = Number(stepEl.getAttribute("data-step-index") || "0");
      if (
        selectedFlowStep?.sessionId === sessionId &&
        selectedFlowStep?.stepIndex === stepIndex
      ) {
        selectedFlowStep = null;
      } else {
        selectedFlowStep = { sessionId, stepIndex };
      }
      await refreshFlowTrace();
      return;
    }

    const openBtn = target.closest("[data-open-full-event]");
    if (openBtn instanceof HTMLElement) {
      const eventId = openBtn.getAttribute("data-open-full-event") || "";
      switchTab("debugger");
      await refresh();
      const found = lastRenderedEvents.find((e) => e.id === eventId);
      if (found) {
        showDetails(found, { scrollPanel: true, scrollRow: true });
      }
    }
  });
}

async function onControlsChanged() {
  state.uiState.statusPreset = el.statusPreset.value;
  state.uiState.statusExact = "";
  state.uiState.method = el.methodFilter.value;
  state.uiState.domainInclude = el.domainInclude.value;
  state.uiState.domainExclude = el.domainExclude.value;
  state.uiState.groupSort = el.groupSort ? el.groupSort.value : "failures";
  state.uiState.search = el.search.value;
  state.uiState.limit = Number(el.limit.value || 200);

  await saveUiState();
  await refresh();
}

async function saveUiState() {
  await chrome.runtime.sendMessage({
    type: "api:save-ui-state",
    uiState: state.uiState,
  });
}

function applyStateToControls() {
  el.statusPreset.value = String(state.uiState.statusPreset || "all");
  el.methodFilter.value = String(state.uiState.method || "ALL");
  el.domainInclude.value = String(state.uiState.domainInclude || "");
  el.domainExclude.value = String(state.uiState.domainExclude || "");
  if (el.groupSort) {
    el.groupSort.value = String(state.uiState.groupSort || "failures");
  }
  el.search.value = String(state.uiState.search || "");
  el.limit.value = String(state.uiState.limit || 200);
  if (el.traceWindowFilter) {
    el.traceWindowFilter.value = String(state.uiState.traceWindowId || "");
  }

  updatePauseButton();
  updateXhrFetchButton();
  updateBusinessTrafficButton();
  updateFocusView();
  renderPinnedEndpoints();
}

function updatePauseButton() {
  el.pauseBtn.textContent = state.capturePaused ? "Resume" : "Pause";
}

function updateXhrFetchButton() {
  el.xhrFetchOnlyBtn.textContent = state.uiState.xhrFetchOnly
    ? "XHR and Fetch"
    : "All Types";
}

function updateBusinessTrafficButton() {
  const enabled = Boolean(state.uiState.businessTrafficOnly);
  el.businessTrafficBtn.textContent = enabled
    ? "Business Traffic Only: On"
    : "Business Traffic Only";
  el.businessTrafficBtn.classList.toggle("success", enabled);
}

async function refresh() {
  if (activeTabId === null) {
    render([], { total: 0, shown: 0, failed: 0 });
    renderGroups([]);
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: "api:get-events",
    tabId: activeTabId,
    filters: state.uiState,
  });

  if (!response?.ok) {
    render([], { total: 0, shown: 0, failed: 0 });
    renderGroups([]);
    return;
  }

  const groupsResp = await chrome.runtime.sendMessage({
    type: "api:get-groups",
    tabId: activeTabId,
    filters: state.uiState,
    limit: 10,
  });

  render(
    response.events || [],
    response.summary || { total: 0, shown: 0, failed: 0 },
  );
  renderGroups(groupsResp?.ok ? groupsResp.groups || [] : []);
}

async function refreshTraceState() {
  if (!el.traceWindowFilter || !el.traceStateText) {
    return;
  }

  if (activeTabId === null) {
    traceWindows = [];
    activeTraceId = "";
    renderTraceControls();
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: "api:get-traces",
    tabId: activeTabId,
  });

  if (!response?.ok) {
    traceWindows = [];
    activeTraceId = "";
    renderTraceControls();
    return;
  }

  traceWindows = Array.isArray(response.traces) ? response.traces : [];
  activeTraceId = String(response.activeTraceId || "");

  const selected = String(state.uiState.traceWindowId || "");
  if (selected && !traceWindows.some((trace) => trace.id === selected)) {
    state.uiState.traceWindowId = "";
    await saveUiState();
  }

  renderTraceControls();
}

function renderTraceControls() {
  if (!el.traceWindowFilter || !el.traceStateText) {
    return;
  }

  const options = ['<option value="">All Requests</option>'];
  for (const trace of traceWindows) {
    const start = formatTime(trace.startAt);
    const end = Number.isFinite(trace.endAt) ? formatTime(trace.endAt) : "live";
    const label = String(trace.label || "Trace");
    options.push(
      `<option value="${escapeHtml(trace.id || "")}">${escapeHtml(`${label} (${start} - ${end})`)}</option>`,
    );
  }

  el.traceWindowFilter.innerHTML = options.join("");
  el.traceWindowFilter.value = String(state.uiState.traceWindowId || "");

  if (!activeTraceId) {
    el.traceStateText.textContent = "Trace: inactive";
  } else {
    const active = traceWindows.find((trace) => trace.id === activeTraceId);
    const label = String(active?.label || "Trace");
    const since = formatTime(active?.startAt);
    el.traceStateText.textContent = `Trace: active (${label}) since ${since}`;
  }
}

function render(events, summary) {
  el.summary.textContent = `Shown ${summary.shown} of ${summary.total} requests | Failed: ${summary.failed}`;
  const orderedEvents = Array.isArray(events)
    ? [...events].sort(
        (a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0),
      )
    : [];
  lastRenderedEvents = orderedEvents;

  if (orderedEvents.length === 0) {
    el.rows.innerHTML = "";
    el.emptyState.style.display = "block";
    renderSearchHits([]);
    hideDetails();
    return;
  }

  el.emptyState.style.display = "none";
  el.rows.innerHTML = orderedEvents.map((event) => rowHtml(event)).join("");
  renderSearchHits(orderedEvents);
  updateRowSelectionInDom();

  if (selectedEvent?.id) {
    const refreshed = orderedEvents.find(
      (event) => event.id === selectedEvent.id,
    );
    if (refreshed) {
      showDetails(refreshed, { scrollPanel: false, scrollRow: false });
    } else {
      hideDetails();
    }
  }
}

function rowHtml(event) {
  const time = formatTime(event.timestamp);
  const status = Number(event.statusCode || 0);
  const statusText = event.error
    ? `ERR (${event.error})`
    : String(status || "-");
  const statusClass =
    status >= 400 || event.error || status === 0 ? "code-fail" : "code-ok";
  const duration = event.durationMs === null ? "-" : `${event.durationMs}ms`;
  const url = String(event.url || "");
  const method = String(event.method || "-");
  const type = String(event.type || "-");
  const matchHint = buildMatchHint(event);

  const selectedClass =
    selectedEventId && event.id === selectedEventId ? " row-selected" : "";

  return `
    <tr class="clickable${selectedClass}" data-event-id="${escapeHtml(event.id || "")}">
      <td>${time}</td>
      <td>${highlightSearchMatch(method)}</td>
      <td class="${statusClass}">${highlightSearchMatch(statusText)}</td>
      <td>${highlightSearchMatch(type)}</td>
      <td>${highlightSearchMatch(duration)}</td>
      <td class="match-hint" title="${escapeHtml(matchHint)}">${highlightSearchMatch(matchHint)}</td>
      <td class="url" title="${escapeHtml(url)}">${highlightSearchMatch(url)}</td>
    </tr>
  `;
}

function renderSearchHits(events) {
  const query = String(state?.uiState?.search || "").trim();
  if (!query) {
    el.searchHitsPanel.style.display = "none";
    el.searchHitsRows.innerHTML = "";
    return;
  }

  const hits = events
    .map((event) => ({ event, hit: buildEventSearchHit(event) }))
    .filter((item) => item.hit !== null)
    .slice(0, 20);

  if (hits.length === 0) {
    el.searchHitsPanel.style.display = "block";
    el.searchHitsTitle.textContent = `Search Hits for \"${query}\"`;
    el.searchHitsRows.innerHTML = `<div class="search-hit-row"><div class="search-hit-meta">No direct snippet found</div><div class="search-hit-snippet">The query may match encoded or truncated payload content.</div><div></div></div>`;
    return;
  }

  el.searchHitsPanel.style.display = "block";
  el.searchHitsTitle.textContent = `Search Hits for \"${query}\" (${hits.length})`;
  el.searchHitsRows.innerHTML = hits
    .map(({ event, hit }) => {
      const meta = `${event.method || "-"} ${event.statusCode || "-"} | ${hit.field}`;
      return `
        <div class="search-hit-row">
          <div class="search-hit-meta" title="${escapeHtml(meta)}">${escapeHtml(meta)}</div>
          <div class="search-hit-snippet" title="${escapeHtml(hit.snippet)}">${highlightSearchMatch(hit.snippet)}</div>
          <button type="button" class="search-hit-open" data-open-event-id="${escapeHtml(event.id || "")}">Open</button>
        </div>
      `;
    })
    .join("");
}

function showDetails(event, options = {}) {
  const scrollPanel = options.scrollPanel !== false;
  const scrollRow = options.scrollRow !== false;

  selectedEvent = event;
  selectedEventId = String(event.id || "");
  el.detailsPanel.style.display = "block";
  el.detailsTitle.textContent = `${event.method} ${event.statusCode || "-"} | ${event.type}`;
  el.detailsEndpoint.textContent = String(
    event.endpoint || normalizeEndpoint(event.url || "") || "-",
  );
  el.detailsUrl.textContent = String(event.url || "-");
  el.detailsMethod.textContent = String(event.method || "-");
  el.detailsStatus.textContent = `${event.error ? `ERR (${event.error})` : String(event.statusCode || "-")} | ${event.durationMs === null ? "-" : `${event.durationMs}ms`}`;
  el.detailsInitiator.textContent = String(event.initiator || "-");
  el.detailsTime.textContent = String(
    event.time || formatTime(event.timestamp) || "-",
  );
  el.detailsRequestHeaders.textContent = formatHeaderList(event.requestHeaders);
  el.detailsResponseHeaders.textContent = formatHeaderList(
    event.responseHeaders,
  );
  const requestPayload =
    event.requestBodyPreview && !event.requestBody
      ? event.requestBodyPreview
      : event.requestBody;
  el.detailsRequestBody.textContent = formatPayload(requestPayload);
  el.detailsResponseBody.textContent = formatPayload(event.responseBodyPreview);
  el.detailsJson.textContent = JSON.stringify(event, null, 2);
  updateRowSelectionInDom();

  if (scrollPanel) {
    el.detailsPanel.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  if (scrollRow) {
    const row = el.rows.querySelector(`tr[data-event-id="${event.id}"]`);
    if (row) {
      row.scrollIntoView({ block: "nearest" });
    }
  }
}

function hideDetails() {
  selectedEvent = null;
  selectedEventId = "";
  el.detailsPanel.style.display = "none";
  el.detailsTitle.textContent = "Request details";
  el.detailsEndpoint.textContent = "";
  el.detailsUrl.textContent = "";
  el.detailsMethod.textContent = "";
  el.detailsStatus.textContent = "";
  el.detailsInitiator.textContent = "";
  el.detailsTime.textContent = "";
  el.detailsRequestHeaders.textContent = "";
  el.detailsResponseHeaders.textContent = "";
  el.detailsRequestBody.textContent = "";
  el.detailsResponseBody.textContent = "";
  el.detailsJson.textContent = "";
  updateRowSelectionInDom();
}

function onGlobalKeydown(event) {
  if (event.defaultPrevented || isTypingTarget(event.target)) {
    return;
  }

  const key = String(event.key || "");
  const isDown = key === "ArrowDown" || key === "j" || key === "J";
  const isUp = key === "ArrowUp" || key === "k" || key === "K";
  const isHome = key === "Home";
  const isEnd = key === "End";

  if (!isDown && !isUp && !isHome && !isEnd) {
    return;
  }

  if (lastRenderedEvents.length === 0) {
    return;
  }

  let index = lastRenderedEvents.findIndex((e) => e.id === selectedEventId);

  if (isHome) {
    index = 0;
  } else if (isEnd) {
    index = lastRenderedEvents.length - 1;
  } else if (isDown) {
    index = index < 0 ? 0 : Math.min(index + 1, lastRenderedEvents.length - 1);
  } else if (isUp) {
    index = index < 0 ? lastRenderedEvents.length - 1 : Math.max(index - 1, 0);
  }

  const next = lastRenderedEvents[index];
  if (!next) {
    return;
  }

  event.preventDefault();
  showDetails(next, { scrollPanel: false, scrollRow: true });
}

function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tag = target.tagName;
  return (
    target.isContentEditable ||
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT"
  );
}

function updateRowSelectionInDom() {
  const rows = el.rows.querySelectorAll("tr[data-event-id]");
  for (const row of rows) {
    const isSelected = row.getAttribute("data-event-id") === selectedEventId;
    row.classList.toggle("row-selected", isSelected);
  }
}

function formatHeaderList(headers) {
  if (!Array.isArray(headers) || headers.length === 0) {
    return "No headers captured.";
  }

  return headers
    .map((header) => `${header?.name || ""}: ${header?.value || ""}`.trim())
    .filter((line) => line.length > 1)
    .join("\n");
}

function formatPayload(payload) {
  if (payload === null || payload === undefined) {
    return "No request payload captured.";
  }

  if (typeof payload === "string") {
    return payload;
  }

  try {
    return JSON.stringify(payload, null, 2);
  } catch {
    return String(payload);
  }
}

function normalizeEndpoint(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname}`;
  } catch {
    return String(url || "");
  }
}

function renderGroups(groups) {
  if (!Array.isArray(groups) || groups.length === 0) {
    el.groupRows.innerHTML = "";
    el.groupEmptyState.style.display = "block";
    return;
  }

  el.groupEmptyState.style.display = "none";
  el.groupRows.innerHTML = groups
    .map((group) => {
      const failClass = group.failed > 0 ? "code-fail" : "code-ok";
      const avg = Number.isFinite(group.avgDurationMs)
        ? `${group.avgDurationMs}ms`
        : "-";
      const endpoint = escapeHtml(`${group.method} ${group.endpoint}`);
      const endpointKey = escapeHtml(group.endpoint || "");
      const methodKey = escapeHtml(String(group.method || "ALL"));
      return `
        <tr>
          <td class="group-url group-url-clickable" data-focus-endpoint-cell="${endpointKey}" data-focus-method="${methodKey}" title="Click to focus this endpoint">${endpoint}</td>
          <td>${group.total}</td>
          <td class="${failClass}">${group.failed}</td>
          <td class="${failClass}">${group.failRate}%</td>
          <td>${avg}</td>
          <td class="group-actions">
            <button type="button" data-focus-endpoint="${endpointKey}" data-focus-method="${methodKey}">Focus</button>
            <button type="button" data-pin-endpoint="${endpointKey}">Pin</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

function updateFocusView() {
  const focus = String(state.uiState.endpointFocus || "");
  if (!focus) {
    el.focusText.textContent = "Focus: none";
    return;
  }
  el.focusText.textContent = `Focus: ${focus}`;
}

function renderPinnedEndpoints() {
  const pinned = Array.isArray(state.uiState.pinnedEndpoints)
    ? state.uiState.pinnedEndpoints
    : [];

  if (pinned.length === 0) {
    el.pinnedWrap.innerHTML = "";
    return;
  }

  el.pinnedWrap.innerHTML = pinned
    .map(
      (endpoint) =>
        `<button type="button" class="pin-chip" data-endpoint-chip="${escapeHtml(endpoint)}" title="Focus ${escapeHtml(endpoint)}">${escapeHtml(endpoint)}</button>`,
    )
    .join("");
}

async function setEndpointFocus(endpoint, method = "ALL") {
  state.uiState.endpointFocus = endpoint || "";

  // Focusing an endpoint should reveal its traffic immediately rather than
  // inheriting a stale search/status filter that hides everything.
  if (state.uiState.endpointFocus) {
    state.uiState.search = "";
    state.uiState.statusPreset = "all";
    state.uiState.statusExact = "";
    state.uiState.method = String(method || "ALL").toUpperCase();
    state.uiState.domainInclude = "";
    state.uiState.domainExclude = "";
    state.uiState.businessTrafficOnly = false;
    state.uiState.xhrFetchOnly = false;
  }

  await saveUiState();
  applyStateToControls();
  await refresh();

  if (lastRenderedEvents.length > 0) {
    showDetails(lastRenderedEvents[0], { scrollPanel: true, scrollRow: true });
  }
}

async function togglePinnedEndpoint(endpoint) {
  if (!endpoint) {
    return;
  }

  const set = new Set(
    Array.isArray(state.uiState.pinnedEndpoints)
      ? state.uiState.pinnedEndpoints
      : [],
  );

  if (set.has(endpoint)) {
    set.delete(endpoint);
  } else {
    set.add(endpoint);
  }

  state.uiState.pinnedEndpoints = [...set];
  await saveUiState();
  applyStateToControls();
}

async function applyStatusPreset(preset, searchText, exactStatus) {
  state.uiState.statusPreset = preset;
  state.uiState.search = searchText;
  state.uiState.statusExact = exactStatus || "";
  await saveUiState();
  applyStateToControls();
  await refresh();
}

async function exportFiltered(format) {
  if (activeTabId === null) {
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: "api:export-events",
    tabId: activeTabId,
    filters: state.uiState,
    format,
  });

  if (!response?.ok) {
    return;
  }

  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const extension = format === "csv" ? "csv" : "json";
  const host = String(el.tabHost.textContent || "crm").replace(
    /[^a-z0-9.-]/gi,
    "_",
  );
  const fileName = `crm-api-${host}-${ts}.${extension}`;
  const mime =
    format === "csv"
      ? "text/csv;charset=utf-8"
      : "application/json;charset=utf-8";
  downloadText(response.content || "", fileName, mime);
}

function downloadText(content, fileName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function formatTime(timestamp) {
  if (!Number.isFinite(timestamp)) {
    return "-";
  }
  const d = new Date(timestamp);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function safeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "Unknown tab";
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function highlightSearchMatch(value) {
  const text = String(value ?? "");
  const query = String(state?.uiState?.search || "").trim();

  if (!query) {
    return escapeHtml(text);
  }

  const source = text.toLowerCase();
  const needle = query.toLowerCase();
  if (!source.includes(needle)) {
    return escapeHtml(text);
  }

  let out = "";
  let cursor = 0;

  while (cursor < text.length) {
    const hitIndex = source.indexOf(needle, cursor);
    if (hitIndex < 0) {
      out += escapeHtml(text.slice(cursor));
      break;
    }

    out += escapeHtml(text.slice(cursor, hitIndex));
    out += `<span class="search-hit">${escapeHtml(text.slice(hitIndex, hitIndex + needle.length))}</span>`;
    cursor = hitIndex + needle.length;
  }

  return out;
}

function buildMatchHint(event) {
  const hit = buildEventSearchHit(event);
  if (!hit) {
    return "-";
  }

  return `${hit.field}: ${hit.snippet}`;
}

function buildEventSearchHit(event) {
  const query = String(state?.uiState?.search || "")
    .trim()
    .toLowerCase();
  if (!query) {
    return null;
  }

  const fields = [
    ["response", String(event.responseBodyPreview || "")],
    [
      "request",
      String(
        event.requestBodyPreview || stringifyForSearch(event.requestBody) || "",
      ),
    ],
    ["response headers", stringifyForSearch(event.responseHeaders)],
    ["request headers", stringifyForSearch(event.requestHeaders)],
    ["url", String(event.url || "")],
    ["endpoint", String(event.endpoint || "")],
    ["error", String(event.error || "")],
    ["initiator", String(event.initiator || "")],
    ["status", String(event.statusCode || "")],
    ["method", String(event.method || "")],
  ];

  for (const [label, raw] of fields) {
    if (!raw) {
      continue;
    }
    const lower = raw.toLowerCase();
    const idx = lower.indexOf(query);
    if (idx < 0) {
      continue;
    }

    const start = Math.max(0, idx - 18);
    const end = Math.min(raw.length, idx + query.length + 24);
    const excerpt = raw.slice(start, end).replace(/\s+/g, " ").trim();
    return {
      field: label,
      snippet: excerpt,
    };
  }

  return null;
}

function stringifyForSearch(value) {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function mergeTerms(existing, extra) {
  const terms = `${existing},${extra}`
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  return [...new Set(terms)].join(",");
}

function debounce(fn, delayMs) {
  let timer = null;
  return (...args) => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      fn(...args);
    }, delayMs);
  };
}

function startAutoRefresh() {
  if (autoRefreshTimer !== null) {
    return;
  }
  autoRefreshTimer = setInterval(async () => {
    if (!state.capturePaused) {
      if (activeTab === "flow-trace") {
        await refreshFlowTrace();
      } else if (activeTab === "console-logs") {
        await refreshConsoleLogs();
      } else {
        await refresh();
      }
    }
  }, 2000);

  window.addEventListener("unload", stopAutoRefresh);
}

function stopAutoRefresh() {
  if (autoRefreshTimer !== null) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
}

// ────────────────────────────────────────────────────────────
// Flow Trace
// ────────────────────────────────────────────────────────────

function switchTab(tab) {
  activeTab = tab;
  const isDebugger = tab === "debugger";
  const isFlowTrace = tab === "flow-trace";
  const isConsoleLogs = tab === "console-logs";
  if (el.debuggerSection) {
    el.debuggerSection.style.display = isDebugger ? "" : "none";
  }
  if (el.debuggerTableSection) {
    el.debuggerTableSection.style.display = isDebugger ? "" : "none";
  }
  if (el.flowTraceSection) {
    el.flowTraceSection.style.display = isFlowTrace ? "" : "none";
  }
  if (el.consoleLogsSection) {
    el.consoleLogsSection.style.display = isConsoleLogs ? "" : "none";
  }
  if (el.tabDebuggerBtn) {
    el.tabDebuggerBtn.classList.toggle("tab-active", isDebugger);
  }
  if (el.tabFlowTraceBtn) {
    el.tabFlowTraceBtn.classList.toggle("tab-active", isFlowTrace);
  }
  if (el.tabConsoleLogsBtn) {
    el.tabConsoleLogsBtn.classList.toggle("tab-active", isConsoleLogs);
  }
  if (isFlowTrace) {
    void refreshFlowTrace();
  }
  if (isConsoleLogs) {
    void refreshConsoleLogs();
  }
}

async function refreshFlowTrace() {
  if (activeTabId === null) {
    el.flowSummary.textContent = "No active tab.";
    el.flowSessionsList.innerHTML = "";
    return;
  }

  const resp = await chrome.runtime.sendMessage({
    type: "api:get-flow-sessions",
    tabId: activeTabId,
  });

  if (!resp?.ok) {
    el.flowSummary.textContent = "Failed to load sessions.";
    el.flowSessionsList.innerHTML = "";
    return;
  }

  renderFlowSessions(resp.sessions || []);
}

function renderFlowSessions(sessions) {
  if (sessions.length === 0) {
    el.flowSummary.textContent = "No flow sessions detected.";
    el.flowSessionsList.innerHTML =
      '<div class="empty">No sessions found. XHR/Fetch requests that contain a UUID in the URL path will be grouped here automatically.</div>';
    return;
  }

  const plural = sessions.length !== 1 ? "s" : "";
  el.flowSummary.textContent = `${sessions.length} session${plural} detected`;
  el.flowSessionsList.innerHTML = sessions
    .map((session) => renderSessionHtml(session))
    .join("");
}

function renderSessionHtml(session) {
  const isExpanded = expandedSessions.has(session.sessionId);
  const hasFails = session.failedCalls > 0;
  const badgeClass = hasFails ? "flow-badge-fail" : "flow-badge-ok";
  const badgeText = hasFails
    ? `${session.failedCalls} error${session.failedCalls !== 1 ? "s" : ""}`
    : "OK";
  const timeRange = `${formatTime(session.firstSeen)} \u2013 ${formatTime(session.lastSeen)}`;
  const shortId = `${session.sessionId.slice(0, 8)}\u2026`;
  const callsLabel = `${session.totalCalls} call${session.totalCalls !== 1 ? "s" : ""}`;
  const chevron = isExpanded ? "\u25b2" : "\u25bc";

  const stepsHtml = isExpanded ? renderStepsHtml(session) : "";

  return `
    <div class="flow-session" data-session-id="${escapeHtml(session.sessionId)}">
      <div class="flow-session-head" data-toggle-session="${escapeHtml(session.sessionId)}" title="${escapeHtml(session.sessionId)}">
        <code>${escapeHtml(shortId)}</code>
        <span class="${badgeClass}">${badgeText}</span>
        <span>${escapeHtml(callsLabel)}</span>
        <span style="color:#6b7280;">${escapeHtml(timeRange)}</span>
        <span style="margin-left:auto;">${chevron}</span>
      </div>
      <div class="flow-session-steps${isExpanded ? " open" : ""}">
        ${stepsHtml}
      </div>
    </div>
  `;
}

function renderStepsHtml(session) {
  return session.steps
    .map((event, index) => {
      const isFail = isEventFailure(event);
      const isSelected =
        selectedFlowStep?.sessionId === session.sessionId &&
        selectedFlowStep?.stepIndex === index;

      const statusText = event.error ? "ERR" : String(event.statusCode || "-");
      const statusClass = isFail ? "code-fail" : "code-ok";
      const duration =
        event.durationMs === null ? "-" : `${event.durationMs}ms`;

      let urlPath = event.url || "";
      try {
        const u = new URL(event.url);
        urlPath = u.pathname + (u.search ? u.search.slice(0, 40) : "");
      } catch {
        // keep original
      }

      let stepClass = "flow-step";
      if (isFail) {
        stepClass += " flow-step-error";
      }
      if (isSelected) {
        stepClass += " flow-step-selected";
      }

      const errorBadge = isFail
        ? `<span class="flow-step-error-badge">!</span>`
        : "";

      const detailsHtml = isSelected
        ? renderStepDetailsHtml(session, index)
        : "";

      return `
        <div class="${stepClass}"
          data-flow-step="${escapeHtml(session.sessionId)}"
          data-step-index="${index}">
          <span>${escapeHtml(formatTime(event.timestamp))}</span>
          <span>${escapeHtml(event.method || "-")}</span>
          <span class="${statusClass}">${escapeHtml(statusText)}${errorBadge}</span>
          <span>${escapeHtml(duration)}</span>
          <span class="url" title="${escapeHtml(event.url || "")}">${escapeHtml(urlPath)}</span>
        </div>
        ${detailsHtml}
      `;
    })
    .join("");
}

function renderStepDetailsHtml(session, stepIndex) {
  const event = session.steps[stepIndex];
  const prevEvent = stepIndex > 0 ? session.steps[stepIndex - 1] : null;

  const reqPayload = formatPayload(
    event.requestBodyPreview ||
      (event.requestBody ? stringifyForSearch(event.requestBody) : null),
  );
  const respPreview = formatPayload(event.responseBodyPreview);

  const errorLine = event.error
    ? `<div style="color:#b91c1c;font-weight:700;margin-bottom:4px;">${escapeHtml(String(event.statusCode || ""))} ${escapeHtml(event.error)}</div>`
    : "";

  const deltaHtml =
    isEventFailure(event) && prevEvent ? renderDeltaHtml(prevEvent, event) : "";

  return `
    <div class="flow-step-detail">
      ${errorLine}
      <div style="font-size:10px;color:#64748b;word-break:break-all;margin-bottom:6px;">${escapeHtml(event.url || "-")}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div>
          <div class="flow-detail-label">Request Payload</div>
          <pre class="flow-detail-pre">${escapeHtml(reqPayload)}</pre>
        </div>
        <div>
          <div class="flow-detail-label">Response Preview</div>
          <pre class="flow-detail-pre">${escapeHtml(respPreview)}</pre>
        </div>
      </div>
      ${deltaHtml}
      <button type="button" class="flow-open-btn" data-open-full-event="${escapeHtml(event.id || "")}">Open in Debugger \u2197</button>
    </div>
  `;
}

function renderDeltaHtml(prevEvent, currentEvent) {
  const prevRespKeys = extractJsonTopLevelKeys(prevEvent.responseBodyPreview);
  const currReqRaw =
    currentEvent.requestBodyPreview ||
    stringifyForSearch(currentEvent.requestBody);
  const currReqKeys = extractJsonTopLevelKeys(currReqRaw);

  if (prevRespKeys.size === 0 && currReqKeys.size === 0) {
    return "";
  }

  const missing = [...prevRespKeys].filter((k) => !currReqKeys.has(k));
  const forwarded = [...prevRespKeys].filter((k) => currReqKeys.has(k));
  const extra = [...currReqKeys].filter((k) => !prevRespKeys.has(k));

  const rows = [
    ...missing.map(
      (k) =>
        `<div class="flow-delta-field"><span class="flow-delta-missing">\u2717 not sent</span><code>${escapeHtml(k)}</code><span style="color:#9ca3af;font-size:10px;">in prev. response, missing from request</span></div>`,
    ),
    ...forwarded.map(
      (k) =>
        `<div class="flow-delta-field"><span class="flow-delta-present">\u2713 sent</span><code>${escapeHtml(k)}</code></div>`,
    ),
    ...extra.map(
      (k) =>
        `<div class="flow-delta-field"><span style="color:#0455bf;font-weight:700;">+ extra</span><code>${escapeHtml(k)}</code><span style="color:#9ca3af;font-size:10px;">in request, not in prev. response</span></div>`,
    ),
  ].join("");

  if (!rows) {
    return "";
  }

  return `
    <div class="flow-delta">
      <div class="flow-delta-title">&#9888; Payload Field Delta \u2014 Previous response vs. this request</div>
      ${rows}
    </div>
  `;
}

function extractJsonTopLevelKeys(text) {
  const keys = new Set();
  if (!text) {
    return keys;
  }
  try {
    const obj = JSON.parse(text);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      for (const key of Object.keys(obj)) {
        keys.add(key);
      }
    }
  } catch {
    // not JSON
  }
  return keys;
}

function isEventFailure(event) {
  const status = Number(event.statusCode || 0);
  return Boolean(event.error) || status >= 400;
}

async function refreshConsoleLogs() {
  if (!el.consoleSummary || !el.consoleRows || !el.consoleEmptyState) {
    return;
  }

  if (activeTabId === null) {
    el.consoleSummary.textContent = "No active tab.";
    el.consoleRows.innerHTML = "";
    el.consoleEmptyState.style.display = "block";
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: "api:get-console-logs",
    tabId: activeTabId,
    limit: 500,
  });

  if (!response?.ok) {
    el.consoleSummary.textContent = "Failed to load console logs.";
    el.consoleRows.innerHTML = "";
    el.consoleEmptyState.style.display = "block";
    return;
  }

  renderConsoleLogs(response.logs || [], response.summary || {});
}

function renderConsoleLogs(logs, summary) {
  if (!el.consoleSummary || !el.consoleRows || !el.consoleEmptyState) {
    return;
  }

  const total = Number(summary.total || logs.length || 0);
  const shown = Number(summary.shown || logs.length || 0);
  el.consoleSummary.textContent = `Shown ${shown} of ${total} log entries`;

  if (!Array.isArray(logs) || logs.length === 0) {
    el.consoleRows.innerHTML = "";
    el.consoleEmptyState.style.display = "block";
    return;
  }

  el.consoleEmptyState.style.display = "none";
  el.consoleRows.innerHTML = logs.map((entry) => consoleRowHtml(entry)).join("");
}

function consoleRowHtml(entry) {
  const level = String(entry.level || "log").toLowerCase();
  const message = String(entry.message || "");
  const location = String(entry.location || "");

  return `
    <tr>
      <td>${escapeHtml(formatTime(entry.timestamp))}</td>
      <td><span class="console-level console-level-${escapeHtml(level)}">${escapeHtml(level)}</span></td>
      <td class="console-message" title="${escapeHtml(message)}">${escapeHtml(message)}</td>
      <td class="console-location" title="${escapeHtml(location)}">${escapeHtml(location)}</td>
    </tr>
  `;
}
