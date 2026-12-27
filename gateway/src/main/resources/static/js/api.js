// Всё общение с сервером и хранение настроек в браузере.

const TOKEN_KEY = "token";
const PREFS_KEY = "llm_prefs"; // имя, адрес, модель: не секрет, лежит в localStorage
const KEY_KEY = "llm_key";     // сам API-ключ: в localStorage или sessionStorage (см. "Remember")

export const PRESETS = {
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.5-flash-lite" },
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  custom: { baseUrl: "", model: "" },
};

// ---------------------------------------------------------------- токен входа

export const session = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  set token(value) { localStorage.setItem(TOKEN_KEY, value); },
  clear() { localStorage.removeItem(TOKEN_KEY); },
};

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

// ---------------------------------------------------------------- настройки LLM

function readJson(storage, key) {
  try { return JSON.parse(storage.getItem(key) || "null"); } catch { return null; }
}

export function loadLlmSettings() {
  const prefs = readJson(localStorage, PREFS_KEY) || {};
  const remembered = localStorage.getItem(KEY_KEY);
  const apiKey = remembered ?? sessionStorage.getItem(KEY_KEY) ?? "";
  return {
    preset: prefs.preset || "gemini",
    name: prefs.name || "",
    baseUrl: prefs.baseUrl ?? PRESETS.gemini.baseUrl,
    model: prefs.model ?? PRESETS.gemini.model,
    apiKey,
    remember: remembered !== null,
  };
}

export function saveLlmSettings({ preset, name, baseUrl, model, apiKey, remember }) {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ preset, name, baseUrl, model }));
  localStorage.removeItem(KEY_KEY);
  sessionStorage.removeItem(KEY_KEY);
  if (apiKey) (remember ? localStorage : sessionStorage).setItem(KEY_KEY, apiKey);
}

export function forgetLlmKey() {
  localStorage.removeItem(KEY_KEY);
  sessionStorage.removeItem(KEY_KEY);
}

export function clearSessionKey() {
  sessionStorage.removeItem(KEY_KEY);
}

/** Заголовки, с которыми настройки уходят на сервер вместе с сообщением. */
export function llmHeaders() {
  const s = loadLlmSettings();
  const headers = {};
  if (s.apiKey) headers["X-LLM-Key"] = s.apiKey;
  if (s.model) headers["X-LLM-Model"] = s.model;
  if (s.baseUrl) headers["X-LLM-Base-Url"] = s.baseUrl;
  return headers;
}

// ---------------------------------------------------------------- запросы

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * api("/api/chats", { method: "POST", body: {...}, headers: {...} })
 * Возвращает разобранный JSON (или null). При ошибке бросает ApiError с понятным текстом.
 */
export async function api(path, { method = "GET", body, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  const token = session.token;
  if (token) requestHeaders.Authorization = "Bearer " + token;

  let response;
  try {
    response = await fetch(path, {
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check that it is running.", 0);
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);

  if (response.status === 401 && token && !path.startsWith("/api/auth/")) {
    onUnauthorized();
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  }
  if (!response.ok) {
    const message = (data && (data.error || data.message)) || `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return data;
}
