const DEFAULTS = {
  provider: "googlefree",
  batchSize: 30,
  autoTranslateOnLoad: true,
  libreApiUrl: "https://libretranslate.de/translate",
  libreApiKey: "",
  azureEndpoint: "https://api.cognitive.microsofttranslator.com",
  azureKey: "",
  azureRegion: "",
};

const el = {
  provider: document.getElementById("provider"),
  batchSize: document.getElementById("batchSize"),
  autoTranslateOnLoad: document.getElementById("autoTranslateOnLoad"),
  libreApiUrl: document.getElementById("libreApiUrl"),
  libreApiKey: document.getElementById("libreApiKey"),
  azureEndpoint: document.getElementById("azureEndpoint"),
  azureKey: document.getElementById("azureKey"),
  azureRegion: document.getElementById("azureRegion"),
  saveBtn: document.getElementById("saveBtn"),
  status: document.getElementById("status"),
};

void load();
el.saveBtn.addEventListener("click", save);

async function load() {
  const values = await chrome.storage.sync.get(Object.keys(DEFAULTS));
  const merged = { ...DEFAULTS, ...values };

  el.provider.value = String(merged.provider);
  el.batchSize.value = String(merged.batchSize);
  el.autoTranslateOnLoad.value = String(Boolean(merged.autoTranslateOnLoad));
  el.libreApiUrl.value = String(merged.libreApiUrl || "");
  el.libreApiKey.value = String(merged.libreApiKey || "");
  el.azureEndpoint.value = String(merged.azureEndpoint || "");
  el.azureKey.value = String(merged.azureKey || "");
  el.azureRegion.value = String(merged.azureRegion || "");
}

async function save() {
  const next = {
    provider: el.provider.value,
    batchSize: clampNumber(Number(el.batchSize.value), 1, 100, 30),
    autoTranslateOnLoad: el.autoTranslateOnLoad.value === "true",
    libreApiUrl: el.libreApiUrl.value.trim(),
    libreApiKey: el.libreApiKey.value.trim(),
    azureEndpoint: el.azureEndpoint.value.trim(),
    azureKey: el.azureKey.value.trim(),
    azureRegion: el.azureRegion.value.trim(),
  };

  await chrome.storage.sync.set(next);
  showStatus("Saved");
}

function clampNumber(value, min, max, fallback) {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

function showStatus(text) {
  el.status.textContent = text;
  window.setTimeout(() => {
    el.status.textContent = "";
  }, 1800);
}
