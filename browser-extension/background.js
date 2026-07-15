const MAX_EVENTS = 5000;
const MAX_CONSOLE_LOGS = 2000;

const DEFAULT_TRANSLATION_SETTINGS = {
  provider: "googlefree",
  batchSize: 30,
  autoTranslateOnLoad: true,
  libreApiUrl: "https://libretranslate.de/translate",
  libreApiKey: "",
  azureEndpoint: "https://api.cognitive.microsofttranslator.com",
  azureKey: "",
  azureRegion: "",
};

const DEFAULT_UI_STATE = {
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
};

const MAX_STORED_EVENTS = 2000;

const requestStartById = new Map();
const requestHeadersById = new Map();
const responseHeadersById = new Map();
const requestBodyById = new Map();
let apiEvents = [];
const consoleLogsByTab = new Map();
const traceWindowsByTab = new Map();
let capturePaused = false;
let uiState = { ...DEFAULT_UI_STATE };
let persistTimer = null;

void initializeState();
void initializeTranslationSettings();

function schedulePersist() {
  if (persistTimer !== null) {
    return;
  }
  persistTimer = setTimeout(async () => {
    persistTimer = null;
    try {
      await chrome.storage.local.set({
        apiEvents: apiEvents.slice(0, MAX_STORED_EVENTS),
      });
    } catch {
      // Storage write failed — not fatal.
    }
  }, 1500);
}

chrome.runtime.onInstalled.addListener(async () => {
  await initializeState();
  await initializeTranslationSettings();
  console.log("[Endpointly] Extension installed");
});

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) {
      return;
    }
    requestStartById.set(details.requestId, details.timeStamp);
    if (details.requestBody) {
      requestBodyById.set(
        details.requestId,
        serializeRequestBody(details.requestBody),
      );
    }
  },
  { urls: ["<all_urls>"] },
  ["requestBody"],
);

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0) {
      return;
    }
    requestHeadersById.set(
      details.requestId,
      serializeHeaders(details.requestHeaders),
    );
  },
  { urls: ["<all_urls>"] },
  ["requestHeaders"],
);

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0) {
      return;
    }
    responseHeadersById.set(
      details.requestId,
      serializeHeaders(details.responseHeaders),
    );
  },
  { urls: ["<all_urls>"] },
  ["responseHeaders"],
);

chrome.webRequest.onCompleted.addListener(
  (details) => {
    recordNetworkEvent(details, null);
  },
  { urls: ["<all_urls>"] },
);

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    recordNetworkEvent(details, details.error || "Network error");
  },
  { urls: ["<all_urls>"] },
);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "translate-batch") {
    handleTranslateBatch(message)
      .then((translated) => sendResponse({ ok: true, translated }))
      .catch((error) =>
        sendResponse({ ok: false, error: String(error?.message || error) }),
      );
    return true;
  }

  if (message?.type === "get-settings") {
    chrome.storage.sync
      .get(Object.keys(DEFAULT_TRANSLATION_SETTINGS))
      .then((settings) =>
        sendResponse({
          ok: true,
          settings: { ...DEFAULT_TRANSLATION_SETTINGS, ...settings },
        }),
      )
      .catch((error) =>
        sendResponse({ ok: false, error: String(error?.message || error) }),
      );
    return true;
  }

  if (message?.type === "api:get-state") {
    sendResponse({
      ok: true,
      state: {
        capturePaused,
        uiState,
      },
    });
    return false;
  }

  if (message?.type === "api:set-paused") {
    capturePaused = Boolean(message.paused);
    void chrome.storage.local.set({ capturePaused });
    sendResponse({ ok: true, capturePaused });
    return false;
  }

  if (message?.type === "api:save-ui-state") {
    uiState = {
      ...uiState,
      ...sanitizeUiState(message.uiState || {}),
    };
    void chrome.storage.local.set({ uiState });
    sendResponse({ ok: true, uiState });
    return false;
  }

  if (message?.type === "api:page-network-event") {
    const tabId = Number.isInteger(sender?.tab?.id) ? sender.tab.id : null;
    mergePageNetworkEvent(message.event || {}, tabId);
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "api:page-console-log") {
    const tabId = Number.isInteger(sender?.tab?.id) ? sender.tab.id : null;
    mergePageConsoleLog(message.event || {}, tabId);
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "api:clear-events") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    if (tabId === null) {
      apiEvents = [];
    } else {
      apiEvents = apiEvents.filter((event) => event.tabId !== tabId);
    }
    schedulePersist();
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "api:start-trace") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    if (tabId === null) {
      sendResponse({ ok: false, error: "Invalid tab" });
      return false;
    }
    const trace = startTraceWindow(tabId, message.label);
    sendResponse({ ok: true, trace });
    return false;
  }

  if (message?.type === "api:stop-trace") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    if (tabId === null) {
      sendResponse({ ok: false, error: "Invalid tab" });
      return false;
    }
    const trace = stopTraceWindow(tabId);
    sendResponse({ ok: true, trace });
    return false;
  }

  if (message?.type === "api:get-traces") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    if (tabId === null) {
      sendResponse({ ok: true, traces: [], activeTraceId: "" });
      return false;
    }
    const traces = getTraceWindows(tabId);
    const activeTrace = traces.find((item) => !Number.isFinite(item.endAt));
    sendResponse({
      ok: true,
      traces,
      activeTraceId: activeTrace?.id || "",
    });
    return false;
  }

  if (message?.type === "api:get-events") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    const filters = sanitizeUiState(message.filters || {});
    const filtered = applyFilters(apiEvents, tabId, filters);
    const ordered = [...filtered].sort(
      (a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0),
    );
    const limit = clamp(
      Number(filters.limit || DEFAULT_UI_STATE.limit),
      20,
      1000,
    );
    const events = ordered.slice(0, limit);

    sendResponse({
      ok: true,
      events,
      summary: {
        total: filtered.length,
        shown: events.length,
        failed: filtered.filter((event) => isFailure(event)).length,
      },
    });
    return false;
  }

  if (message?.type === "api:get-groups") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    const filters = sanitizeUiState(message.filters || {});
    const filtered = applyFilters(apiEvents, tabId, filters);
    const groups = buildEndpointGroups(
      filtered,
      clamp(Number(message.limit || 12), 3, 50),
      String(filters.groupSort || "failures"),
    );

    sendResponse({
      ok: true,
      groups,
    });
    return false;
  }

  if (message?.type === "api:export-events") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    const filters = sanitizeUiState(message.filters || {});
    const format = String(message.format || "json").toLowerCase();
    const filtered = applyFilters(apiEvents, tabId, filters).sort(
      (a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0),
    );

    if (format === "csv") {
      sendResponse({
        ok: true,
        format: "csv",
        content: toCsv(filtered),
        count: filtered.length,
      });
      return false;
    }

    sendResponse({
      ok: true,
      format: "json",
      content: JSON.stringify(filtered, null, 2),
      count: filtered.length,
    });
    return false;
  }

  if (message?.type === "api:get-flow-sessions") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    const sessions = buildFlowSessions(apiEvents, tabId);
    sendResponse({ ok: true, sessions });
    return false;
  }

  if (message?.type === "api:get-console-logs") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    const limit = clamp(Number(message.limit || 200), 20, 2000);
    let logs = [];

    if (tabId === null) {
      for (const chunk of consoleLogsByTab.values()) {
        logs.push(...chunk);
      }
      logs.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
    } else {
      logs = [...(consoleLogsByTab.get(tabId) || [])];
    }

    const sliced = logs.slice(0, limit);
    sendResponse({
      ok: true,
      logs: sliced,
      summary: {
        total: logs.length,
        shown: sliced.length,
      },
    });
    return false;
  }

  if (message?.type === "api:clear-console-logs") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : null;
    if (tabId === null) {
      consoleLogsByTab.clear();
    } else {
      consoleLogsByTab.delete(tabId);
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

async function initializeState() {
  try {
    const stored = await chrome.storage.local.get([
      "capturePaused",
      "uiState",
      "apiEvents",
    ]);
    capturePaused = Boolean(stored.capturePaused);
    uiState = {
      ...DEFAULT_UI_STATE,
      ...sanitizeUiState(stored.uiState || {}),
    };
    if (Array.isArray(stored.apiEvents) && stored.apiEvents.length > 0) {
      apiEvents = stored.apiEvents;
      console.log(
        `[Endpointly] Restored ${apiEvents.length} events from storage.`,
      );
    }
  } catch (error) {
    console.warn("[Endpointly] Failed to load local state:", error);
  }
}

async function initializeTranslationSettings() {
  try {
    const existing = await chrome.storage.sync.get(
      Object.keys(DEFAULT_TRANSLATION_SETTINGS),
    );
    const next = {};

    for (const [key, value] of Object.entries(DEFAULT_TRANSLATION_SETTINGS)) {
      if (existing[key] === undefined) {
        next[key] = value;
      }
    }

    if (Object.keys(next).length > 0) {
      await chrome.storage.sync.set(next);
      console.log("[Endpointly] Initialized default settings");
    }

    if (
      existing.provider === "libretranslate" &&
      String(existing.libreApiKey || "").trim().length === 0
    ) {
      await chrome.storage.sync.set({ provider: "googlefree" });
      console.log(
        "[Endpointly] Switched provider to Google Free for no-key compatibility",
      );
    }
  } catch (error) {
    console.error("[Endpointly] Failed to initialize settings:", error);
  }
}

async function handleTranslateBatch(message) {
  const settings = await chrome.storage.sync.get(
    Object.keys(DEFAULT_TRANSLATION_SETTINGS),
  );
  const merged = { ...DEFAULT_TRANSLATION_SETTINGS, ...settings };

  const provider = String(merged.provider || "googlefree");
  const lines = Array.isArray(message.lines) ? message.lines : [];

  if (lines.length === 0) {
    return [];
  }

  if (provider === "mock") {
    return translateWithMock(lines);
  }

  if (provider === "googlefree") {
    return translateWithGoogleFree(lines);
  }

  if (provider === "libretranslate") {
    try {
      return await translateWithLibre(lines, merged);
    } catch (error) {
      console.warn(
        "[Endpointly] LibreTranslate failed, falling back to Google Free:",
        String(error?.message || error),
      );
      return translateWithGoogleFree(lines);
    }
  }

  if (provider === "azure") {
    if (!isAzureConfigured(merged)) {
      return translateWithGoogleFree(lines);
    }
    return translateWithAzure(lines, merged);
  }

  return translateWithGoogleFree(lines);
}

function translateWithMock(lines) {
  return lines;
}

async function translateWithGoogleFree(lines) {
  const translated = [];

  for (const line of lines) {
    const url = new URL("https://translate.googleapis.com/translate_a/single");
    url.searchParams.set("client", "gtx");
    url.searchParams.set("sl", "auto");
    url.searchParams.set("tl", "en");
    url.searchParams.set("dt", "t");
    url.searchParams.set("q", line);

    const response = await fetch(url.toString(), {
      method: "GET",
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `Google free translate failed (${response.status}): ${text}`,
      );
    }

    const data = await response.json();
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      throw new Error(
        "Google free translate response format was not recognized.",
      );
    }

    const segments = data[0]
      .map((part) => (Array.isArray(part) ? part[0] : ""))
      .filter((part) => typeof part === "string");

    translated.push(segments.join("") || line);
  }

  return translated;
}

function isAzureConfigured(settings) {
  const endpoint = String(settings.azureEndpoint || "").trim();
  const key = String(settings.azureKey || "").trim();
  const region = String(settings.azureRegion || "").trim();
  return endpoint.length > 0 && key.length > 0 && region.length > 0;
}

async function translateWithLibre(lines, settings) {
  const requestedUrl = String(settings.libreApiUrl || "").trim();
  const fallbackUrls = [
    requestedUrl,
    "https://translate.argosopentech.com/translate",
    "https://libretranslate.com/translate",
  ].filter((url, index, arr) => url.length > 0 && arr.indexOf(url) === index);

  let lastError = null;
  for (const url of fallbackUrls) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          q: lines,
          source: "auto",
          target: "en",
          format: "text",
          api_key: settings.libreApiKey || undefined,
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(
          `LibreTranslate failed (${response.status}) at ${url}: ${text}`,
        );
      }

      const data = await response.json();
      if (Array.isArray(data.translatedText)) {
        return data.translatedText;
      }
      if (typeof data.translatedText === "string") {
        return [data.translatedText];
      }
      throw new Error(
        `LibreTranslate response format was not recognized for ${url}.`,
      );
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("No LibreTranslate endpoint succeeded.");
}

async function translateWithAzure(lines, settings) {
  const endpoint = String(settings.azureEndpoint || "").replace(/\/$/, "");
  const key = String(settings.azureKey || "").trim();
  const region = String(settings.azureRegion || "").trim();

  if (!endpoint || !key || !region) {
    throw new Error(
      "Azure settings are incomplete. Open extension options and set endpoint, key, and region.",
    );
  }

  const url = `${endpoint}/translate?api-version=3.0&to=en`;
  const body = lines.map((text) => ({ Text: text }));

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Ocp-Apim-Subscription-Key": key,
      "Ocp-Apim-Subscription-Region": region,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Azure Translator failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  if (!Array.isArray(data)) {
    throw new Error("Azure Translator response format was not recognized.");
  }

  const translated = [];
  for (const item of data) {
    const text = item?.translations?.[0]?.text;
    if (typeof text !== "string") {
      throw new Error("Azure Translator returned an invalid translation item.");
    }
    translated.push(text);
  }

  return translated;
}

function recordNetworkEvent(details, errorText) {
  if (capturePaused || details.tabId < 0) {
    requestStartById.delete(details.requestId);
    return;
  }

  const start = requestStartById.get(details.requestId);
  requestStartById.delete(details.requestId);

  const statusCode = Number(details.statusCode || 0);
  const method = String(details.method || "GET").toUpperCase();
  const durationMs = Number.isFinite(start)
    ? Math.max(0, Math.round(details.timeStamp - start))
    : null;
  const url = String(details.url || "");
  const hostname = safeGetHostname(url);
  const endpoint = normalizeEndpoint(url);

  const event = {
    id: `${details.requestId}-${Math.round(details.timeStamp)}`,
    requestId: String(details.requestId),
    tabId: details.tabId,
    timestamp: Math.round(details.timeStamp),
    time: new Date(details.timeStamp).toISOString(),
    type: String(details.type || "unknown"),
    method,
    url,
    hostname,
    endpoint,
    statusCode,
    durationMs,
    error: errorText ? String(errorText) : "",
    initiator: String(details.initiator || details.documentUrl || ""),
    requestHeaders: requestHeadersById.get(details.requestId) || [],
    responseHeaders: responseHeadersById.get(details.requestId) || [],
    requestBody: requestBodyById.get(details.requestId) || null,
    requestBodyPreview: "",
    responseBodyPreview: "",
  };

  apiEvents.unshift(event);
  requestHeadersById.delete(details.requestId);
  responseHeadersById.delete(details.requestId);
  requestBodyById.delete(details.requestId);
  if (apiEvents.length > MAX_EVENTS) {
    apiEvents.length = MAX_EVENTS;
  }
  schedulePersist();
}

function applyFilters(events, tabId, filters) {
  const search = String(filters.search || "")
    .trim()
    .toLowerCase();
  const includeDomains = parseDomainList(filters.domainInclude);
  const excludeDomains = parseDomainList(filters.domainExclude);
  const method = String(filters.method || "ALL").toUpperCase();
  const statusPreset = String(filters.statusPreset || "all");
  const statusExact = String(filters.statusExact || "").trim();
  const endpointFocus = String(filters.endpointFocus || "")
    .trim()
    .toLowerCase();
  const traceWindowId = String(filters.traceWindowId || "").trim();
  const xhrFetchOnly = Boolean(filters.xhrFetchOnly);
  const businessTrafficOnly = Boolean(filters.businessTrafficOnly);
  const traceWindow = resolveTraceWindow(tabId, traceWindowId);

  return events.filter((event) => {
    if (tabId !== null && event.tabId !== tabId) {
      return false;
    }

    if (traceWindow) {
      const ts = Number(event.timestamp || 0);
      if (ts < traceWindow.startAt || ts > traceWindow.endAt) {
        return false;
      }
    }

    if (
      xhrFetchOnly &&
      event.type !== "xmlhttprequest" &&
      event.type !== "fetch"
    ) {
      return false;
    }

    if (method !== "ALL" && event.method !== method) {
      return false;
    }

    if (!passesStatusPreset(event, statusPreset)) {
      return false;
    }

    if (statusExact) {
      const status = Number(event.statusCode || 0);
      if (String(status) !== statusExact) {
        return false;
      }
    }

    if (endpointFocus) {
      const endpoint = normalizeEndpoint(event.url).toLowerCase();
      if (endpoint !== endpointFocus) {
        return false;
      }
    }

    if (businessTrafficOnly && !isLikelyBusinessTraffic(event)) {
      return false;
    }

    if (
      includeDomains.length > 0 &&
      !includeDomains.some((domain) => event.hostname.includes(domain))
    ) {
      return false;
    }

    if (excludeDomains.some((domain) => event.hostname.includes(domain))) {
      return false;
    }

    if (search) {
      const requestBodyText = stringifyForSearch(event.requestBody);
      const requestHeadersText = stringifyForSearch(event.requestHeaders);
      const responseHeadersText = stringifyForSearch(event.responseHeaders);
      const haystack = [
        event.url,
        event.method,
        String(event.statusCode || ""),
        event.hostname,
        event.error,
        event.initiator,
        event.endpoint,
        event.responseBodyPreview,
        requestBodyText,
        requestHeadersText,
        responseHeadersText,
      ]
        .join(" ")
        .toLowerCase();

      if (!haystack.includes(search)) {
        return false;
      }
    }

    return true;
  });
}

function startTraceWindow(tabId, rawLabel) {
  const label = String(rawLabel || "").trim().slice(0, 80) || "Trace";
  const current = getTraceWindows(tabId);
  const now = Date.now();

  for (const item of current) {
    if (!Number.isFinite(item.endAt)) {
      item.endAt = now;
    }
  }

  const trace = {
    id: `trace-${tabId}-${now}-${Math.random().toString(36).slice(2, 8)}`,
    label,
    startAt: now,
    endAt: NaN,
  };

  current.unshift(trace);
  if (current.length > 30) {
    current.length = 30;
  }
  traceWindowsByTab.set(tabId, current);
  return trace;
}

function stopTraceWindow(tabId) {
  const current = getTraceWindows(tabId);
  const now = Date.now();
  let stopped = null;
  for (const item of current) {
    if (!Number.isFinite(item.endAt)) {
      item.endAt = now;
      stopped = item;
      break;
    }
  }
  traceWindowsByTab.set(tabId, current);
  return stopped;
}

function getTraceWindows(tabId) {
  const existing = traceWindowsByTab.get(tabId);
  if (!Array.isArray(existing)) {
    return [];
  }
  return existing;
}

function resolveTraceWindow(tabId, traceWindowId) {
  if (tabId === null || !traceWindowId) {
    return null;
  }

  const traces = getTraceWindows(tabId);
  const found = traces.find((trace) => trace.id === traceWindowId);
  if (!found) {
    return null;
  }

  return {
    startAt: Number(found.startAt || 0),
    endAt: Number.isFinite(found.endAt) ? Number(found.endAt) : Date.now(),
  };
}

function buildEndpointGroups(events, limit, sortBy) {
  const groups = new Map();

  for (const event of events) {
    const endpoint = normalizeEndpoint(event.url);
    const key = `${event.method} ${endpoint}`;
    const current = groups.get(key) || {
      method: event.method,
      endpoint,
      total: 0,
      failed: 0,
      lastStatus: 0,
      lastError: "",
      avgDurationMs: null,
      _durationSum: 0,
      _durationCount: 0,
      lastSeen: event.timestamp,
    };

    current.total += 1;
    if (isFailure(event)) {
      current.failed += 1;
    }
    current.lastStatus = Number(event.statusCode || 0);
    current.lastError = event.error || "";
    current.lastSeen = Math.max(current.lastSeen, Number(event.timestamp || 0));

    if (Number.isFinite(event.durationMs)) {
      current._durationSum += Number(event.durationMs);
      current._durationCount += 1;
      current.avgDurationMs = Math.round(
        current._durationSum / current._durationCount,
      );
    }

    groups.set(key, current);
  }

  const normalized = [...groups.values()].map((group) => ({
      method: group.method,
      endpoint: group.endpoint,
      total: group.total,
      failed: group.failed,
      failRate:
        group.total > 0 ? Math.round((group.failed / group.total) * 100) : 0,
      lastStatus: group.lastStatus,
      lastError: group.lastError,
      avgDurationMs: group.avgDurationMs,
      lastSeen: group.lastSeen,
    }));

  const mode = ["failures", "failRate", "slowest"].includes(sortBy)
    ? sortBy
    : "failures";

  return normalized
    .sort((a, b) => {
      if (mode === "slowest") {
        const aAvg = Number.isFinite(a.avgDurationMs) ? a.avgDurationMs : -1;
        const bAvg = Number.isFinite(b.avgDurationMs) ? b.avgDurationMs : -1;
        if (bAvg !== aAvg) {
          return bAvg - aAvg;
        }
      }

      if (mode === "failRate") {
        if (b.failRate !== a.failRate) {
          return b.failRate - a.failRate;
        }
      }

      if (b.failed !== a.failed) {
        return b.failed - a.failed;
      }
      if (b.failRate !== a.failRate) {
        return b.failRate - a.failRate;
      }
      return b.total - a.total;
    })
    .slice(0, limit);
}

function extractSessionId(url) {
  const match = String(url || "").match(
    /\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\b/i,
  );
  return match ? match[1].toLowerCase() : null;
}

function buildFlowSessions(events, tabId) {
  const bySession = new Map();

  for (const event of events) {
    if (tabId !== null && event.tabId !== tabId) {
      continue;
    }
    if (event.type !== "xmlhttprequest" && event.type !== "fetch") {
      continue;
    }
    const sessionId = extractSessionId(event.url);
    if (!sessionId) {
      continue;
    }
    if (!bySession.has(sessionId)) {
      bySession.set(sessionId, []);
    }
    bySession.get(sessionId).push(event);
  }

  const sessions = [];
  for (const [sessionId, steps] of bySession) {
    const sorted = [...steps].sort(
      (a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0),
    );
    const failedCalls = sorted.filter((e) => isFailure(e)).length;
    sessions.push({
      sessionId,
      steps: sorted,
      totalCalls: sorted.length,
      failedCalls,
      firstSeen: Number(sorted[0]?.timestamp || 0),
      lastSeen: Number(sorted[sorted.length - 1]?.timestamp || 0),
    });
  }

  return sessions.sort((a, b) => b.lastSeen - a.lastSeen);
}

function normalizeEndpoint(url) {
  try {
    const u = new URL(url);
    const path = u.pathname
      .replace(
        /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi,
        ":guid",
      )
      .replace(/\b\d{3,}\b/g, ":id")
      .replace(/\b[0-9a-f]{16,}\b/gi, ":hex");

    return `${u.hostname}${path}`;
  } catch {
    return String(url || "");
  }
}

function toCsv(events) {
  const headers = [
    "time",
    "method",
    "statusCode",
    "type",
    "durationMs",
    "hostname",
    "url",
    "error",
    "initiator",
  ];

  const rows = events.map((event) => [
    event.time,
    event.method,
    event.statusCode,
    event.type,
    event.durationMs,
    event.hostname,
    event.url,
    event.error,
    event.initiator,
  ]);

  return [headers, ...rows]
    .map((row) => row.map(escapeCsv).join(","))
    .join("\n");
}

function escapeCsv(value) {
  const text = String(value ?? "").replaceAll('"', '""');
  return `"${text}"`;
}

function passesStatusPreset(event, preset) {
  const status = Number(event.statusCode || 0);
  const failed = isFailure(event);

  if (preset === "all") {
    return true;
  }

  if (preset === "errors") {
    return failed;
  }

  if (preset === "network") {
    return Boolean(event.error) || status === 0;
  }

  if (preset === "2xx") {
    return status >= 200 && status < 300;
  }

  if (preset === "3xx") {
    return status >= 300 && status < 400;
  }

  if (preset === "4xx") {
    return status >= 400 && status < 500;
  }

  if (preset === "5xx") {
    return status >= 500;
  }

  if (preset === "4xx5xx") {
    return status >= 400;
  }

  if (["401", "403", "404", "409", "422", "429"].includes(preset)) {
    return String(status) === preset;
  }

  return failed;
}

function isFailure(event) {
  const status = Number(event.statusCode || 0);
  return Boolean(event.error) || status >= 400 || status === 0;
}

function isLikelyBusinessTraffic(event) {
  const hostname = String(event.hostname || "").toLowerCase();
  const url = String(event.url || "").toLowerCase();
  const type = String(event.type || "").toLowerCase();

  if (!hostname || !url) {
    return true;
  }

  if (type !== "xmlhttprequest" && type !== "fetch") {
    return false;
  }

  const noiseHosts = [
    "browser.pipe.aria.microsoft.com",
    "eu-mobile.events.data.microsoft.com",
    "dc.services.visualstudio.com",
    "applicationinsights.azure.com",
    "applicationinsights.microsoft.com",
    "onecollector",
    "collector",
    "telemetry",
    "analytics",
    "segment.io",
    "googletagmanager.com",
    "google-analytics.com",
    "doubleclick.net",
    "hotjar.com",
    "sentry.io",
    "datadoghq.com",
    "newrelic.com",
    "clarity.ms",
    "optimizely.com",
  ];

  if (noiseHosts.some((needle) => hostname.includes(needle))) {
    return false;
  }

  const noisePaths = [
    "/collect",
    "/track",
    "/telemetry",
    "/metrics",
    "/beacon",
    "/log",
    "/diagnostic",
    "/monitor",
    "/rum",
    "/ping",
    "/events",
  ];

  if (noisePaths.some((needle) => url.includes(needle))) {
    return false;
  }

  return true;
}

function mergePageNetworkEvent(rawEvent, tabId) {
  if (tabId === null || !rawEvent || typeof rawEvent !== "object") {
    return;
  }

  const url = String(rawEvent.url || "");
  if (!url) {
    return;
  }

  const method = String(rawEvent.method || "GET").toUpperCase();
  const timestamp = Number.isFinite(rawEvent.timestamp)
    ? Number(rawEvent.timestamp)
    : Date.now();
  const statusCode = Number(rawEvent.statusCode || 0);
  const responseBodyPreview = cleanPreviewText(rawEvent.responseBodyPreview);
  const requestBodyPreview = cleanPreviewText(rawEvent.requestBodyPreview);
  const requestHeaders = sanitizeHeaderObject(rawEvent.requestHeaders);
  const responseHeaders = sanitizeHeaderObject(rawEvent.responseHeaders);

  let bestIndex = -1;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let i = 0; i < apiEvents.length; i += 1) {
    const event = apiEvents[i];
    if (event.tabId !== tabId) {
      continue;
    }
    if (event.url !== url) {
      continue;
    }
    if (event.method !== method) {
      continue;
    }

    const distance = Math.abs(Number(event.timestamp || 0) - timestamp);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }

  if (bestIndex >= 0 && bestDistance <= 15000) {
    const existing = apiEvents[bestIndex];
    existing.responseBodyPreview =
      responseBodyPreview || existing.responseBodyPreview || "";
    existing.requestBodyPreview =
      requestBodyPreview || existing.requestBodyPreview || "";
    existing.requestHeaders =
      requestHeaders.length > 0
        ? requestHeaders
        : existing.requestHeaders || [];
    existing.responseHeaders =
      responseHeaders.length > 0
        ? responseHeaders
        : existing.responseHeaders || [];
    if (statusCode > 0 && Number(existing.statusCode || 0) === 0) {
      existing.statusCode = statusCode;
    }
    schedulePersist();
    return;
  }

  const fallbackEvent = {
    id: `probe-${tabId}-${Math.round(timestamp)}-${Math.random().toString(36).slice(2, 8)}`,
    requestId: `probe-${Math.round(timestamp)}`,
    tabId,
    timestamp: Math.round(timestamp),
    time: new Date(timestamp).toISOString(),
    type: "fetch",
    method,
    url,
    hostname: safeGetHostname(url),
    endpoint: normalizeEndpoint(url),
    statusCode,
    durationMs: null,
    error: "",
    initiator: String(rawEvent.initiator || ""),
    requestHeaders,
    responseHeaders,
    requestBody: requestBodyPreview ? { text: requestBodyPreview } : null,
    requestBodyPreview,
    responseBodyPreview,
  };

  apiEvents.unshift(fallbackEvent);
  if (apiEvents.length > MAX_EVENTS) {
    apiEvents.length = MAX_EVENTS;
  }
  schedulePersist();
}

function mergePageConsoleLog(rawEvent, tabId) {
  if (tabId === null || !rawEvent || typeof rawEvent !== "object") {
    return;
  }

  const level = sanitizeConsoleLevel(rawEvent.level);
  const message = cleanPreviewText(rawEvent.message).slice(0, 12000);
  if (!message) {
    return;
  }

  const timestamp = Number.isFinite(rawEvent.timestamp)
    ? Number(rawEvent.timestamp)
    : Date.now();

  const entry = {
    id: `console-${tabId}-${Math.round(timestamp)}-${Math.random().toString(36).slice(2, 8)}`,
    tabId,
    timestamp: Math.round(timestamp),
    time: new Date(timestamp).toISOString(),
    level,
    message,
    location: cleanPreviewText(rawEvent.location).slice(0, 1000),
  };

  const existing = consoleLogsByTab.get(tabId) || [];
  existing.unshift(entry);
  if (existing.length > MAX_CONSOLE_LOGS) {
    existing.length = MAX_CONSOLE_LOGS;
  }
  consoleLogsByTab.set(tabId, existing);
}

function sanitizeConsoleLevel(value) {
  const level = String(value || "log").toLowerCase();
  if (["debug", "log", "info", "warn", "error"].includes(level)) {
    return level;
  }
  return "log";
}

function sanitizeHeaderObject(rawHeaders) {
  if (!rawHeaders || typeof rawHeaders !== "object") {
    return [];
  }

  return Object.entries(rawHeaders)
    .slice(0, 80)
    .map(([name, value]) => ({
      name: String(name || "").trim(),
      value: String(value ?? "").slice(0, 600),
    }))
    .filter((header) => header.name.length > 0);
}

function cleanPreviewText(value) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value).replace(/\s+/g, " ").trim().slice(0, 12000);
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

function serializeHeaders(headers) {
  if (!Array.isArray(headers)) {
    return [];
  }

  return headers
    .map((header) => {
      const name = String(header?.name || "").trim();
      if (!name) {
        return null;
      }

      return {
        name,
        value: String(header?.value ?? ""),
      };
    })
    .filter(Boolean);
}

function serializeRequestBody(requestBody) {
  if (!requestBody || typeof requestBody !== "object") {
    return null;
  }

  const payload = {};

  if (requestBody.error) {
    payload.error = String(requestBody.error);
  }

  if (requestBody.formData && typeof requestBody.formData === "object") {
    payload.formData = requestBody.formData;
  }

  if (Array.isArray(requestBody.raw) && requestBody.raw.length > 0) {
    payload.raw = requestBody.raw
      .map((chunk) => {
        if (!chunk?.bytes) {
          return null;
        }

        const bytes = new Uint8Array(chunk.bytes);
        const text = decodeBytes(bytes);
        return {
          bytesBase64: bytesToBase64(bytes),
          text,
        };
      })
      .filter(Boolean);
  }

  return Object.keys(payload).length > 0 ? payload : null;
}

function decodeBytes(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return "";
  }
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
}

function sanitizeUiState(raw) {
  return {
    xhrFetchOnly:
      raw.xhrFetchOnly !== undefined
        ? Boolean(raw.xhrFetchOnly)
        : DEFAULT_UI_STATE.xhrFetchOnly,
    statusPreset: [
      "all",
      "errors",
      "network",
      "2xx",
      "3xx",
      "4xx",
      "5xx",
      "4xx5xx",
      "401",
      "403",
      "404",
      "409",
      "422",
      "429",
    ].includes(raw.statusPreset)
      ? raw.statusPreset
      : DEFAULT_UI_STATE.statusPreset,
    statusExact:
      typeof raw.statusExact === "string"
        ? raw.statusExact.replace(/[^0-9]/g, "").slice(0, 3)
        : DEFAULT_UI_STATE.statusExact,
    endpointFocus:
      typeof raw.endpointFocus === "string"
        ? raw.endpointFocus.trim()
        : DEFAULT_UI_STATE.endpointFocus,
    pinnedEndpoints: Array.isArray(raw.pinnedEndpoints)
      ? [
          ...new Set(
            raw.pinnedEndpoints
              .filter((item) => typeof item === "string")
              .map((item) => item.trim())
              .filter((item) => item.length > 0),
          ),
        ].slice(0, 30)
      : DEFAULT_UI_STATE.pinnedEndpoints,
    method:
      typeof raw.method === "string"
        ? raw.method.toUpperCase()
        : DEFAULT_UI_STATE.method,
    search:
      typeof raw.search === "string" ? raw.search : DEFAULT_UI_STATE.search,
    domainInclude:
      typeof raw.domainInclude === "string"
        ? raw.domainInclude
        : DEFAULT_UI_STATE.domainInclude,
    domainExclude:
      typeof raw.domainExclude === "string"
        ? raw.domainExclude
        : DEFAULT_UI_STATE.domainExclude,
    groupSort: ["failures", "failRate", "slowest"].includes(raw.groupSort)
      ? raw.groupSort
      : DEFAULT_UI_STATE.groupSort,
    traceWindowId:
      typeof raw.traceWindowId === "string"
        ? raw.traceWindowId.trim().slice(0, 120)
        : DEFAULT_UI_STATE.traceWindowId,
    businessTrafficOnly:
      raw.businessTrafficOnly !== undefined
        ? Boolean(raw.businessTrafficOnly)
        : DEFAULT_UI_STATE.businessTrafficOnly,
    limit: clamp(Number(raw.limit || DEFAULT_UI_STATE.limit), 20, 1000),
  };
}

function parseDomainList(text) {
  return String(text || "")
    .split(/[\s,;]+/)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
}

function safeGetHostname(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}
