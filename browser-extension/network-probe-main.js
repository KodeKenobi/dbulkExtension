// Runs in the page's MAIN world (declared in manifest.json).
// Intercepts fetch/XHR and posts events to the content script via window.postMessage.
(function () {
  if (window.__endpointlyProbeInstalled) {
    return;
  }
  window.__endpointlyProbeInstalled = true;

  const MAX_PREVIEW = 50000;

  function toAbsoluteUrl(rawUrl) {
    const text = String(rawUrl || "").trim();
    if (!text) {
      return "";
    }
    try {
      return new URL(text, window.location.href).href;
    } catch {
      return text;
    }
  }

  function toPreviewText(value) {
    if (value === null || value === undefined) {
      return "";
    }
    if (typeof value === "string") {
      return value.slice(0, MAX_PREVIEW);
    }
    try {
      return JSON.stringify(value).slice(0, MAX_PREVIEW);
    } catch {
      return String(value).slice(0, MAX_PREVIEW);
    }
  }

  function normalizeHeaders(headersLike) {
    const out = {};
    try {
      if (!headersLike) {
        return out;
      }
      if (typeof headersLike.forEach === "function") {
        headersLike.forEach((value, key) => {
          out[String(key).toLowerCase()] = String(value);
        });
        return out;
      }
      if (Array.isArray(headersLike)) {
        for (const pair of headersLike) {
          if (!Array.isArray(pair) || pair.length < 2) {
            continue;
          }
          out[String(pair[0]).toLowerCase()] = String(pair[1]);
        }
        return out;
      }
      for (const [key, value] of Object.entries(headersLike)) {
        out[String(key).toLowerCase()] = String(value);
      }
    } catch {
      return out;
    }
    return out;
  }

  function emit(event) {
    window.postMessage(
      {
        source: "endpointly-probe",
        event,
      },
      "*",
    );
  }

  function emitConsole(level, args) {
    emit({
      kind: "console",
      timestamp: Date.now(),
      level: String(level || "log"),
      message: stringifyConsoleArgs(args),
      location: window.location.href,
    });
  }

  function stringifyConsoleArgs(args) {
    if (!Array.isArray(args) || args.length === 0) {
      return "";
    }

    return args
      .map((value) => serializeConsoleValue(value, 0))
      .join(" ")
      .slice(0, MAX_PREVIEW);
  }

  function serializeConsoleValue(value, depth) {
    if (value === null) {
      return "null";
    }
    if (value === undefined) {
      return "undefined";
    }

    const type = typeof value;
    if (type === "string") {
      return value;
    }
    if (type === "number" || type === "boolean" || type === "bigint") {
      return String(value);
    }
    if (type === "symbol") {
      return value.toString();
    }
    if (type === "function") {
      return `[Function ${value.name || "anonymous"}]`;
    }

    if (value instanceof Error) {
      const head = value.stack || `${value.name}: ${value.message}`;
      return String(head || "Error");
    }

    if (depth >= 2) {
      return "[Object]";
    }

    try {
      if (Array.isArray(value)) {
        const preview = value
          .slice(0, 12)
          .map((item) => serializeConsoleValue(item, depth + 1));
        return `[${preview.join(", ")}${value.length > 12 ? ", ..." : ""}]`;
      }

      const keys = Object.keys(value);
      const preview = keys.slice(0, 12).map((key) => {
        const next = serializeConsoleValue(value[key], depth + 1);
        return `${key}: ${next}`;
      });
      const suffix = keys.length > 12 ? ", ..." : "";
      return `{ ${preview.join(", ")}${suffix} }`;
    } catch {
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    }
  }

  const consoleLevels = ["debug", "log", "info", "warn", "error"];
  for (const level of consoleLevels) {
    const original = window.console && window.console[level];
    if (typeof original !== "function") {
      continue;
    }

    window.console[level] = function (...args) {
      try {
        emitConsole(level, args);
      } catch {
        // Keep app behavior intact even if probe serialization fails.
      }
      return original.apply(this, args);
    };
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = async function (...args) {
      const startedAt = Date.now();
      const input = args[0];
      const init = args[1] || {};
      const url = toAbsoluteUrl(
        typeof input === "string"
          ? input
          : input && typeof input.url === "string"
            ? input.url
            : "",
      );
      const method = String(
        init.method || (input && input.method) || "GET",
      ).toUpperCase();
      const requestHeaders = normalizeHeaders(
        init.headers || (input && input.headers),
      );
      const requestBodyPreview = toPreviewText(init.body);

      try {
        const response = await originalFetch.apply(this, args);
        const responseHeaders = normalizeHeaders(response.headers);
        let responseBodyPreview = "";
        try {
          const cloned = response.clone();
          const contentType = String(
            response.headers.get("content-type") || "",
          ).toLowerCase();
          const isTextual =
            contentType.includes("json") ||
            contentType.includes("text") ||
            contentType.includes("xml") ||
            contentType.includes("javascript") ||
            contentType.includes("x-www-form-urlencoded");
          if (isTextual || contentType.length === 0) {
            responseBodyPreview = (await cloned.text()).slice(0, MAX_PREVIEW);
          }
        } catch {
          // ignore probe parse errors
        }

        emit({
          timestamp: startedAt,
          url,
          method,
          statusCode: Number(response.status || 0),
          initiator: window.location.href,
          requestHeaders,
          responseHeaders,
          requestBodyPreview,
          responseBodyPreview,
        });

        return response;
      } catch (error) {
        emit({
          timestamp: startedAt,
          url,
          method,
          statusCode: 0,
          initiator: window.location.href,
          requestHeaders,
          requestBodyPreview,
          responseBodyPreview: toPreviewText(error && error.message),
        });
        throw error;
      }
    };
  }

  const OriginalXHR = window.XMLHttpRequest;
  if (typeof OriginalXHR === "function") {
    const originalOpen = OriginalXHR.prototype.open;
    const originalSend = OriginalXHR.prototype.send;
    const originalSetRequestHeader = OriginalXHR.prototype.setRequestHeader;

    OriginalXHR.prototype.open = function (method, url, ...rest) {
      this.__crmProbeMethod = String(method || "GET").toUpperCase();
      this.__crmProbeUrl = toAbsoluteUrl(url);
      this.__crmProbeStartedAt = Date.now();
      this.__crmProbeRequestHeaders = {};
      return originalOpen.call(this, method, url, ...rest);
    };

    OriginalXHR.prototype.setRequestHeader = function (name, value) {
      if (!this.__crmProbeRequestHeaders) {
        this.__crmProbeRequestHeaders = {};
      }
      this.__crmProbeRequestHeaders[String(name).toLowerCase()] = String(value);
      return originalSetRequestHeader.call(this, name, value);
    };

    OriginalXHR.prototype.send = function (body) {
      this.__crmProbeRequestBodyPreview = toPreviewText(body);
      this.addEventListener("loadend", () => {
        let responseBodyPreview = "";
        try {
          const type = String(this.responseType || "").toLowerCase();
          if (!type || type === "text" || type === "json") {
            responseBodyPreview = String(this.responseText || "").slice(
              0,
              MAX_PREVIEW,
            );
          }
        } catch {
          // ignore probe parse errors
        }

        let responseHeaders = {};
        try {
          const raw = String(this.getAllResponseHeaders() || "");
          const lines = raw.split(/\r?\n/);
          for (const line of lines) {
            const idx = line.indexOf(":");
            if (idx <= 0) {
              continue;
            }
            const name = line.slice(0, idx).trim().toLowerCase();
            const value = line.slice(idx + 1).trim();
            if (!name) {
              continue;
            }
            responseHeaders[name] = value;
          }
        } catch {
          responseHeaders = {};
        }

        emit({
          timestamp: Number(this.__crmProbeStartedAt || Date.now()),
          url: String(this.__crmProbeUrl || ""),
          method: String(this.__crmProbeMethod || "GET"),
          statusCode: Number(this.status || 0),
          initiator: window.location.href,
          requestHeaders: this.__crmProbeRequestHeaders || {},
          responseHeaders,
          requestBodyPreview: String(this.__crmProbeRequestBodyPreview || ""),
          responseBodyPreview,
        });
      });

      return originalSend.call(this, body);
    };
  }
})();
