const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "CODE",
  "PRE",
  "TEXTAREA",
  "INPUT",
  "OPTION",
]);

let isTranslating = false;
let observerStarted = false;
let isApplyingTranslations = false;
let translationDisabled = false;
let observerDebounceTimer = null;
const translatedNodes = new WeakSet();
const translatedElements = new WeakSet();
let mutationObserver = null;
let consecutiveProviderFailures = 0;
let providerCooldownUntil = 0;
let lastCooldownLogAt = 0;

const MAX_PROVIDER_FAILURES_BEFORE_COOLDOWN = 3;
const PROVIDER_COOLDOWN_MS = 30000;

console.log("[Web Translator] Content script loaded on:", window.location.href);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("[Web Translator] Received message:", message?.type);
  if (message?.type === "translate-now") {
    void translateDocument()
      .then((result) => {
        if (result?.status === "translated") {
          console.log(
            `[Web Translator] Translation completed. Applied to ${result.applied} items.`,
          );
        } else {
          console.warn(
            "[Web Translator] Translation finished with no changes:",
            result?.message,
          );
        }
        sendResponse({ ok: true, ...result });
      })
      .catch((error) => {
        console.error("[Web Translator] Translation error:", error);
        sendResponse({ ok: false, error: String(error?.message || error) });
      });
    return true;
  }
});

void init();

async function init() {
  installNetworkProbe();

  try {
    const settingsResp = await chrome.runtime.sendMessage({
      type: "get-settings",
    });
    if (!settingsResp?.ok) {
      console.warn(
        "[Web Translator] Failed to get settings, starting mutation observer anyway",
      );
      startMutationObserver();
      return;
    }

    const settings = settingsResp.settings;
    if (settings.autoTranslateOnLoad) {
      await translateDocument();
    }

    if (!observerStarted) {
      startMutationObserver();
      observerStarted = true;
    }
  } catch (error) {
    console.error("[Web Translator] Init error:", error);
    console.log("[Web Translator] Starting mutation observer as fallback");
    startMutationObserver();
  }
}

function installNetworkProbe() {
  if (window.__crmApiProbeBridgeInstalled) {
    return;
  }
  window.__crmApiProbeBridgeInstalled = true;

  window.addEventListener("message", (event) => {
    if (event.source !== window) {
      return;
    }
    const payload = event.data;
    if (!payload || payload.source !== "crm-api-probe") {
      return;
    }

    void chrome.runtime.sendMessage({
      type: "api:page-network-event",
      event: payload.event,
    });
  });

  const script = document.createElement("script");
  script.textContent = `(${networkProbeMain.toString()})();`;
  (document.documentElement || document.head || document.body).appendChild(
    script,
  );
  script.remove();
}

function networkProbeMain() {
  if (window.__crmApiProbeInstalled) {
    return;
  }
  window.__crmApiProbeInstalled = true;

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
        source: "crm-api-probe",
        event,
      },
      "*",
    );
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
}

async function translateDocument() {
  if (isTranslating || translationDisabled) {
    return {
      status: "skipped",
      applied: 0,
      message: isTranslating
        ? "Translation is already in progress."
        : "Translation is disabled.",
    };
  }

  const now = Date.now();
  if (providerCooldownUntil > now) {
    if (now - lastCooldownLogAt > 5000) {
      const seconds = Math.ceil((providerCooldownUntil - now) / 1000);
      console.warn(
        `[Web Translator] Translation temporarily paused after provider failures. Retrying in ${seconds}s.`,
      );
      lastCooldownLogAt = now;
    }
    return {
      status: "cooldown",
      applied: 0,
      message:
        "Translation is temporarily paused after repeated provider failures.",
    };
  }

  isTranslating = true;

  try {
    let settingsResp;
    try {
      settingsResp = await chrome.runtime.sendMessage({
        type: "get-settings",
      });
    } catch (messageError) {
      if (isContextInvalidatedError(messageError)) {
        disableTranslation("Extension context invalidated");
        return {
          status: "disabled",
          applied: 0,
          message: "Extension context invalidated.",
        };
      }
      throw messageError;
    }
    if (!settingsResp?.ok) {
      if (isContextInvalidatedError(settingsResp?.error)) {
        disableTranslation("Extension context invalidated");
        return {
          status: "disabled",
          applied: 0,
          message: "Extension context invalidated.",
        };
      }
      return {
        status: "error",
        applied: 0,
        message: "Failed to read extension settings.",
      };
    }

    const settings = settingsResp.settings;
    const batchSize = Math.max(1, Number(settings.batchSize || 30));

    const nodes = collectTranslatableTextNodes(document.body);
    const work = [];

    for (const nodeTarget of nodes) {
      if (translatedNodes.has(nodeTarget.node)) {
        continue;
      }

      work.push(nodeTarget);
    }

    const attrTargets = collectTranslatableAttributes(document.body);
    for (const target of attrTargets) {
      if (translatedElements.has(target.element) && target.kind !== "value") {
        continue;
      }
      work.push(target);
    }

    if (work.length === 0) {
      return {
        status: "no-work",
        applied: 0,
        message: "No translatable text was found.",
      };
    }

    const uniqueTexts = [...new Set(work.map((item) => item.text))];
    const translatedMap = new Map();
    let firstProviderError = null;

    for (let i = 0; i < uniqueTexts.length; i += batchSize) {
      const batch = uniqueTexts.slice(i, i + batchSize);

      try {
        const response = await chrome.runtime.sendMessage({
          type: "translate-batch",
          lines: batch,
        });

        if (!response?.ok) {
          if (isContextInvalidatedError(response?.error)) {
            disableTranslation("Extension context invalidated");
            return {
              status: "disabled",
              applied: 0,
              message: "Extension context invalidated.",
            };
          }
          if (!firstProviderError) {
            firstProviderError = String(
              response?.error || "Unknown provider error",
            );
          }
          continue;
        }

        if (
          !Array.isArray(response.translated) ||
          response.translated.length !== batch.length
        ) {
          console.error(
            "[Web Translator] Invalid response length from provider",
          );
          continue;
        }

        for (let j = 0; j < batch.length; j += 1) {
          translatedMap.set(batch[j], response.translated[j]);
        }
      } catch (batchError) {
        if (!firstProviderError) {
          firstProviderError = String(
            batchError?.message || batchError || "Unknown batch error",
          );
        }
        continue;
      }
    }

    if (translatedMap.size === 0) {
      if (firstProviderError) {
        registerProviderFailure(firstProviderError);
      }
      console.warn(
        "[Web Translator] No translations were returned by provider.",
      );
      return {
        status: "provider-empty",
        applied: 0,
        message: firstProviderError || "Provider returned no translations.",
      };
    }

    clearProviderFailureState();

    console.log(
      "[Web Translator] Applying translations to",
      work.length,
      "items",
    );

    isApplyingTranslations = true;
    let applied = 0;
    for (const item of work) {
      const translated = translatedMap.get(item.text);
      if (typeof translated !== "string" || translated.length === 0) {
        continue;
      }

      try {
        if (item.kind === "text" && item.node) {
          item.node.nodeValue = preserveLeadingAndTrailingWhitespace(
            item.node.nodeValue || "",
            translated,
          );
          translatedNodes.add(item.node);
          applied += 1;
          continue;
        }

        if (item.kind === "attr" && item.element) {
          item.element.setAttribute(item.attrName, translated);
          translatedElements.add(item.element);
          applied += 1;
          continue;
        }

        if (item.kind === "value" && item.element) {
          item.element.value = translated;
          translatedElements.add(item.element);
          applied += 1;
        }
      } catch (itemError) {
        console.warn(
          "[Web Translator] Failed to apply translation to item:",
          itemError,
        );
      }
    }
    isApplyingTranslations = false;

    console.log(
      "[Web Translator] Translation complete. Applied to",
      applied,
      "items",
    );
    return {
      status: applied > 0 ? "translated" : "unchanged",
      applied,
      message:
        applied > 0
          ? "Translation applied."
          : "Provider returned unchanged text.",
    };
  } catch (error) {
    if (isContextInvalidatedError(error)) {
      disableTranslation("Extension context invalidated");
      return {
        status: "disabled",
        applied: 0,
        message: "Extension context invalidated.",
      };
    }
    console.error("[Web Translator] translateDocument error:", error);
    throw error;
  } finally {
    isApplyingTranslations = false;
    isTranslating = false;
  }
}

function startMutationObserver() {
  if (mutationObserver) {
    return;
  }

  mutationObserver = new MutationObserver((mutations) => {
    if (translationDisabled || isApplyingTranslations) {
      return;
    }

    let hasNewText = false;

    for (const mutation of mutations) {
      if (mutation.type === "characterData") {
        hasNewText = true;
        break;
      }

      if (mutation.type === "childList" && mutation.addedNodes.length > 0) {
        hasNewText = true;
        break;
      }
    }

    if (hasNewText) {
      if (observerDebounceTimer) {
        clearTimeout(observerDebounceTimer);
      }
      observerDebounceTimer = setTimeout(() => {
        void translateDocument();
      }, 600);
    }
  });

  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}

function disableTranslation(reason) {
  translationDisabled = true;
  if (mutationObserver) {
    mutationObserver.disconnect();
    mutationObserver = null;
  }
  if (observerDebounceTimer) {
    clearTimeout(observerDebounceTimer);
    observerDebounceTimer = null;
  }
  console.warn("[Web Translator] Translation disabled:", reason);
}

function registerProviderFailure(errorMessage) {
  consecutiveProviderFailures += 1;
  console.error("[Web Translator] Translation provider error:", errorMessage);

  if (consecutiveProviderFailures >= MAX_PROVIDER_FAILURES_BEFORE_COOLDOWN) {
    providerCooldownUntil = Date.now() + PROVIDER_COOLDOWN_MS;
    lastCooldownLogAt = 0;
    console.warn(
      `[Web Translator] Provider failed ${consecutiveProviderFailures} times. Pausing translation for ${
        PROVIDER_COOLDOWN_MS / 1000
      }s.`,
    );
  }
}

function clearProviderFailureState() {
  consecutiveProviderFailures = 0;
  providerCooldownUntil = 0;
  lastCooldownLogAt = 0;
}

function isContextInvalidatedError(error) {
  const message = String(error?.message || error || "").toLowerCase();
  return message.includes("extension context invalidated");
}

function collectTranslatableTextNodes(root) {
  if (!root) {
    return [];
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.parentElement) {
        return NodeFilter.FILTER_REJECT;
      }

      const parent = node.parentElement;
      if (SKIP_TAGS.has(parent.tagName)) {
        return NodeFilter.FILTER_REJECT;
      }

      if (!isElementVisible(parent)) {
        return NodeFilter.FILTER_REJECT;
      }

      const text = normalizeText(node.nodeValue || "");
      if (!text) {
        return NodeFilter.FILTER_REJECT;
      }

      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const result = [];
  while (walker.nextNode()) {
    result.push({
      kind: "text",
      node: walker.currentNode,
      text: normalizeText(walker.currentNode.nodeValue || ""),
    });
  }
  return result;
}

function collectTranslatableAttributes(root) {
  const result = [];
  const elements = root.querySelectorAll(
    "[placeholder], [title], [aria-label], input[type='button'], input[type='submit']",
  );

  for (const element of elements) {
    if (!isElementVisible(element)) {
      continue;
    }

    const placeholder = normalizeText(
      element.getAttribute("placeholder") || "",
    );
    if (placeholder) {
      result.push({
        kind: "attr",
        element,
        attrName: "placeholder",
        text: placeholder,
      });
    }

    const title = normalizeText(element.getAttribute("title") || "");
    if (title) {
      result.push({ kind: "attr", element, attrName: "title", text: title });
    }

    const ariaLabel = normalizeText(element.getAttribute("aria-label") || "");
    if (ariaLabel) {
      result.push({
        kind: "attr",
        element,
        attrName: "aria-label",
        text: ariaLabel,
      });
    }

    if (element.tagName === "INPUT") {
      const type = String(element.getAttribute("type") || "").toLowerCase();
      if (type === "button" || type === "submit") {
        const valueText = normalizeText(element.value || "");
        if (valueText) {
          result.push({ kind: "value", element, text: valueText });
        }
      }
    }
  }

  return result;
}

function normalizeText(text) {
  return text.replace(/\s+/g, " ").trim();
}

function isElementVisible(el) {
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") {
    return false;
  }

  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function preserveLeadingAndTrailingWhitespace(original, translated) {
  const leading = original.match(/^\s*/)?.[0] || "";
  const trailing = original.match(/\s*$/)?.[0] || "";
  return `${leading}${translated}${trailing}`;
}
