// Точка входа: связывает страницу (index.html) с сервером.

import {
  api, ApiError, session, setUnauthorizedHandler,
  PRESETS, loadLlmSettings, saveLlmSettings, forgetLlmKey, clearSessionKey, llmHeaders,
} from "./api.js";
import { toCsv, buildXlsx, messagesToRows, parseImport, safeFileName, LIMITS } from "./export.js";
import { renderBars, renderLines, renderDonut } from "./charts.js";

const $ = (id) => document.getElementById(id);
// Ссылка на «пустое состояние» нужна заранее: когда элемент убран со страницы, getElementById его уже не найдёт.
const EMPTY_STATE = $("chat-empty");
const number = new Intl.NumberFormat("en-US");

const state = { user: null, chats: [], currentChatId: null, tab: "chat", sending: false, menuChat: null };

/** Создаёт элемент: h("div", { class: "x" }, "текст", другойЭлемент). Текст всегда вставляется как текст. */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

// ================================================================ уведомления

let noticeTimer = null;
function notice(message, kind = "error") {
  const box = $("notice");
  clearTimeout(noticeTimer);
  if (!message) { box.hidden = true; return; }
  box.textContent = message;
  box.className = "notice" + (kind === "info" ? " info" : "");
  box.hidden = false;
  if (kind === "info") noticeTimer = setTimeout(() => { box.hidden = true; }, 5000);
}

function setMsg(id, message, kind = "") {
  const node = $(id);
  node.textContent = message;
  node.className = "form-msg" + (kind ? " " + kind : "");
}

// ================================================================ диалоги

function askDialog({ title, text = "", value = null, okLabel = "OK", danger = false }) {
  const dialog = $("prompt-dialog");
  const input = $("prompt-input");
  $("prompt-title").textContent = title;
  $("prompt-text").textContent = text;
  $("prompt-text").hidden = !text;
  input.hidden = value === null;
  input.value = value ?? "";
  const ok = $("prompt-ok");
  ok.textContent = okLabel;
  ok.className = danger ? "primary danger-btn" : "primary";
  ok.style.background = danger ? "var(--danger)" : "";

  return new Promise((resolve) => {
    const finish = () => {
      dialog.removeEventListener("close", finish);
      resolve(dialog.returnValue === "ok" ? (value === null ? true : input.value.trim()) : null);
    };
    dialog.returnValue = "cancel";
    dialog.addEventListener("close", finish);
    dialog.showModal();
    if (value !== null) { input.focus(); input.select(); }
  });
}

// ================================================================ вход и регистрация

let authMode = "login";

function setAuthMode(mode) {
  authMode = mode;
  const register = mode === "register";
  $("tab-login").classList.toggle("active", !register);
  $("tab-register").classList.toggle("active", register);
  $("tab-login").setAttribute("aria-selected", String(!register));
  $("tab-register").setAttribute("aria-selected", String(register));
  document.querySelectorAll(".register-only").forEach((node) => { node.hidden = !register; });
  $("auth-title").textContent = register ? "Create your account" : "Welcome back";
  $("auth-subtitle").textContent = register ? "It takes less than a minute." : "Sign in to continue to your chats.";
  $("auth-submit").textContent = register ? "Create account" : "Sign in";
  $("auth-password").autocomplete = register ? "new-password" : "current-password";
  $("auth-error").textContent = "";
}

async function submitAuth(event) {
  event.preventDefault();
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const error = $("auth-error");
  error.textContent = "";

  if (!/^\S+@\S+\.\S+$/.test(email)) { error.textContent = "Enter a valid email address."; return; }
  if (authMode === "register") {
    if (password.length < 8) { error.textContent = "Password must be at least 8 characters."; return; }
    if (password !== $("auth-password2").value) { error.textContent = "Passwords do not match."; return; }
  } else if (!password) {
    error.textContent = "Enter your password."; return;
  }

  const button = $("auth-submit");
  button.disabled = true;
  try {
    if (authMode === "register") {
      await api("/api/auth/register", { method: "POST", body: { email, password } });
    }
    const data = await api("/api/auth/login", { method: "POST", body: { email, password } });
    session.token = data.accessToken;
    if (authMode === "register" && $("auth-name").value.trim()) {
      await api("/api/me", { method: "PATCH", body: { displayName: $("auth-name").value.trim() } });
    }
    $("auth-form").reset();
    await showApp();
  } catch (e) {
    error.textContent = e.message;
  } finally {
    button.disabled = false;
  }
}

function logout() {
  session.clear();
  clearSessionKey();
  Object.assign(state, { user: null, chats: [], currentChatId: null, tab: "chat" });
  $("app-view").hidden = true;
  $("auth-view").hidden = false;
  $("messages").replaceChildren(EMPTY_STATE);
  EMPTY_STATE.hidden = false;
  closeMenu();
  notice("");
}

// ================================================================ каркас приложения

async function showApp() {
  state.user = await api("/api/me");
  $("auth-view").hidden = true;
  $("app-view").hidden = false;
  renderUser();
  renderPill();
  showTab("chat");
  await loadChats();
  if (state.chats.length > 0 && state.currentChatId === null) await openChat(state.chats[0].id);
}

function renderUser() {
  const { email, displayName } = state.user;
  const name = displayName || email.split("@")[0];
  $("user-name").textContent = name;
  $("user-email").textContent = email;
  $("user-avatar").textContent = name.trim().charAt(0).toUpperCase() || "?";
}

function renderPill() {
  const s = loadLlmSettings();
  const pill = $("llm-pill");
  if (!s.apiKey) {
    pill.textContent = "No API key. Open Settings";
    pill.className = "pill warn";
  } else {
    pill.textContent = (s.name ? s.name + " \u00b7 " : "") + (s.model || "default model");
    pill.className = "pill";
  }
}

function showTab(tab) {
  state.tab = tab;
  $("nav-chat").classList.toggle("active", tab === "chat");
  $("nav-analytics").classList.toggle("active", tab === "analytics");
  $("nav-chat").setAttribute("aria-selected", String(tab === "chat"));
  $("nav-analytics").setAttribute("aria-selected", String(tab === "analytics"));
  $("chat-pane").hidden = tab !== "chat";
  $("analytics-pane").hidden = tab !== "analytics";
  $("chat-title").hidden = tab !== "chat";
  notice("");
  if (tab === "analytics") loadAnalytics();
}

// ================================================================ список чатов

async function loadChats() {
  state.chats = await api("/api/chats");
  renderChatList();
}

function renderChatList() {
  const list = $("chat-list");
  list.replaceChildren();
  $("chat-list-empty").hidden = state.chats.length > 0;

  for (const chat of state.chats) {
    const dots = h("button", {
      class: "dots", title: "Chat actions", "aria-label": "Chat actions", "aria-haspopup": "menu", "aria-expanded": "false",
    }, "\u22ef");
    dots.addEventListener("click", (event) => { event.stopPropagation(); openMenu(chat, dots); });

    const item = h("li", { class: "chat-item" + (chat.id === state.currentChatId ? " active" : ""), tabindex: "0" },
      h("span", { class: "title" }, chat.title), dots);
    item.addEventListener("click", () => { showTab("chat"); openChat(chat.id); });
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target === item) { showTab("chat"); openChat(chat.id); }
    });
    list.append(item);
  }
}

function currentChat() {
  return state.chats.find((c) => c.id === state.currentChatId) || null;
}

async function openChat(chatId) {
  state.currentChatId = chatId;
  renderChatList();
  $("chat-title").textContent = currentChat()?.title ?? "";
  try {
    renderMessages(await api(`/api/chats/${chatId}/messages`));
  } catch (e) {
    notice(e.message);
  }
}

// ================================================================ сообщения

function renderMessages(messages, { pending = false } = {}) {
  const box = $("messages");
  box.replaceChildren();
  if (messages.length === 0 && !pending) {
    box.append(EMPTY_STATE);
    EMPTY_STATE.hidden = false;
    return;
  }
  EMPTY_STATE.hidden = true;

  for (const m of messages) box.append(messageNode(m));
  if (pending) box.append(h("div", { class: "msg assistant pending" }, "Thinking\u2026"));
  box.scrollTop = box.scrollHeight;
}

function messageNode(m) {
  const node = h("div", { class: "msg " + m.role }, m.content);
  if (m.role === "assistant") {
    const meta = h("div", { class: "meta" });
    const source = m.source || "unknown";
    meta.append(h("span", { class: "badge " + source }, source === "llm" ? "LLM" : source === "cache" ? "Cache" : source === "partial" ? "Partial cache" : "Unknown"));
    meta.append(h("span", { class: "badge" }, `${number.format(m.tokensUsed)} tokens spent`));
    if (m.tokensSaved > 0) meta.append(h("span", { class: "badge saved" }, `${number.format(m.tokensSaved)} tokens saved`));
    node.append(meta);
  }
  return node;
}

async function sendMessage(event) {
  event.preventDefault();
  if (state.sending) return;
  const input = $("message-input");
  const content = input.value.trim();
  if (!content) return;
  notice("");

  state.sending = true;
  $("send-btn").disabled = true;
  try {
    if (state.currentChatId === null) {
      const chat = await api("/api/chats", { method: "POST", body: {} });
      state.chats.unshift(chat);
      state.currentChatId = chat.id;
      renderChatList();
    }
    const chatId = state.currentChatId;
    input.value = "";
    autoGrow();

    const box = $("messages");
    EMPTY_STATE.remove();
    box.append(h("div", { class: "msg user" }, content), h("div", { class: "msg assistant pending" }, "Thinking\u2026"));
    box.scrollTop = box.scrollHeight;

    try {
      await api(`/api/chats/${chatId}/messages`, { method: "POST", body: { content }, headers: llmHeaders() });
    } catch (e) {
      notice(e.message);
    }
    // История берётся с сервера: так на экране ровно то, что сохранено (в том числе вопрос без ответа при ошибке).
    if (state.currentChatId === chatId) renderMessages(await api(`/api/chats/${chatId}/messages`));
    await loadChats();
    $("chat-title").textContent = currentChat()?.title ?? "";
  } catch (e) {
    notice(e.message);
  } finally {
    state.sending = false;
    $("send-btn").disabled = false;
    input.focus();
  }
}

function autoGrow() {
  const input = $("message-input");
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 160) + "px";
}

// ================================================================ меню чата (три точки)

function openMenu(chat, anchor) {
  closeMenu();
  state.menuChat = chat;
  anchor.setAttribute("aria-expanded", "true");
  const menu = $("chat-menu");
  menu.hidden = false;
  const rect = anchor.getBoundingClientRect();
  menu.style.left = Math.min(rect.right + 6, window.innerWidth - menu.offsetWidth - 8) + "px";
  menu.style.top = Math.min(rect.top, window.innerHeight - menu.offsetHeight - 8) + "px";
  menu.querySelector("button").focus();
}

function closeMenu() {
  $("chat-menu").hidden = true;
  state.menuChat = null;
  document.querySelectorAll(".dots[aria-expanded='true']").forEach((b) => b.setAttribute("aria-expanded", "false"));
}

async function onMenuAction(action) {
  const chat = state.menuChat;
  closeMenu();
  if (!chat) return;
  try {
    if (action === "rename") await renameChat(chat);
    else if (action === "delete") await deleteChat(chat);
    else await exportChat(chat, action);
  } catch (e) {
    notice(e.message);
  }
}

async function renameChat(chat) {
  const title = await askDialog({ title: "Rename chat", value: chat.title, okLabel: "Save" });
  if (!title || title === chat.title) return;
  await api(`/api/chats/${chat.id}`, { method: "PATCH", body: { title } });
  await loadChats();
  if (state.currentChatId === chat.id) $("chat-title").textContent = title;
}

async function deleteChat(chat) {
  const ok = await askDialog({
    title: "Delete this chat?",
    text: `"${chat.title}" will disappear from your list. Your token statistics are kept.`,
    okLabel: "Delete", danger: true,
  });
  if (!ok) return;
  await api(`/api/chats/${chat.id}`, { method: "DELETE" });
  if (state.currentChatId === chat.id) {
    state.currentChatId = null;
    renderMessages([]);
    $("chat-title").textContent = "";
  }
  await loadChats();
}

function download(fileName, blob) {
  const url = URL.createObjectURL(blob);
  const link = h("a", { href: url, download: fileName });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportChat(chat, format) {
  const messages = await api(`/api/chats/${chat.id}/messages`);
  if (messages.length === 0) { notice("This chat has no messages to export."); return; }
  const rows = messagesToRows(messages);
  const name = safeFileName(chat.title);
  if (format === "csv") {
    download(name + ".csv", new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  } else {
    download(name + ".xlsx", new Blob([buildXlsx(rows)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }));
  }
}

async function importChat(file) {
  if (!file) return;
  notice("");
  try {
    if (file.size > LIMITS.maxFileBytes) throw new Error("The file is larger than 2 MB.");
    const payload = parseImport(file.name, await file.text());
    const chat = await api("/api/chats/import", { method: "POST", body: payload });
    await loadChats();
    showTab("chat");
    await openChat(chat.id);
    notice(`Imported ${payload.messages.length} messages into "${chat.title}".`, "info");
  } catch (e) {
    notice("Import failed. " + e.message);
  } finally {
    $("import-file").value = "";
  }
}

// ================================================================ аналитика

async function loadAnalytics() {
  let data;
  try {
    data = await api("/api/analytics");
  } catch (e) {
    notice(e.message);
    return;
  }
  const empty = data.requests === 0;
  $("analytics-empty").hidden = !empty;
  $("analytics-content").hidden = empty;
  if (empty) return;

  const total = data.tokensUsed + data.tokensSaved;
  const rate = total > 0 ? Math.round((data.tokensSaved / total) * 100) : 0;
  const hits = (data.bySource.cache || 0) + (data.bySource.partial || 0);
  const hitRate = Math.round((hits / data.requests) * 100);

  const kpi = (label, value, sub, cls = "") =>
    h("div", { class: "kpi" }, h("div", { class: "label" }, label), h("div", { class: "value " + cls }, value), h("div", { class: "sub" }, sub));
  $("kpis").replaceChildren(
    kpi("Requests", number.format(data.requests), "answers from the assistant"),
    kpi("Tokens spent", number.format(data.tokensUsed), "paid LLM calls"),
    kpi("Tokens saved", number.format(data.tokensSaved), "answered without the LLM", "saved"),
    kpi("Savings rate", rate + "%", "saved / (spent + saved)", "saved"),
    kpi("Cache hit rate", hitRate + "%", `${hits} of ${data.requests} answers`),
  );

  const tooltip = $("tooltip");
  renderBars($("chart-bars"), data.rows, tooltip);
  renderLines($("chart-line"), data.rows);
  renderDonut($("chart-donut"), data.bySource);

  const table = $("recent-table");
  const head = h("tr", {}, ...["#", "Chat", "Source", "Spent", "Saved", "When"].map((t, i) => h("th", { class: i === 3 || i === 4 ? "num" : "" }, t)));
  const recent = data.rows.slice(-10).reverse().map((row, i) => h("tr", {},
    h("td", {}, String(data.rows.length - i)),
    h("td", {}, row.chatTitle),
    h("td", {}, row.source ?? "unknown"),
    h("td", { class: "num" }, number.format(row.tokensUsed)),
    h("td", { class: "num" }, number.format(row.tokensSaved)),
    h("td", {}, new Date(row.createdAt).toLocaleString()),
  ));
  table.replaceChildren(head, ...recent);

  if (total === 0) notice("All token counts are 0. The gateway is running in stub mode, or the AI service is not reporting usage yet.", "info");
}

// ================================================================ настройки

function openSettings() {
  const s = loadLlmSettings();
  $("profile-name").value = state.user.displayName ?? "";
  $("profile-email").value = state.user.email;
  $("llm-preset").value = s.preset;
  $("llm-name").value = s.name;
  $("llm-base").value = s.baseUrl;
  $("llm-model").value = s.model;
  $("llm-key").value = s.apiKey;
  $("llm-remember").checked = s.remember;
  for (const id of ["profile-msg", "password-msg", "llm-msg"]) setMsg(id, "");
  for (const id of ["pw-current", "pw-new", "pw-new2"]) $(id).value = "";
  $("settings-dialog").showModal();
}

async function saveProfile(event) {
  event.preventDefault();
  setMsg("profile-msg", "");
  try {
    state.user = await api("/api/me", { method: "PATCH", body: { displayName: $("profile-name").value.trim() } });
    renderUser();
    setMsg("profile-msg", "Profile saved.", "ok");
  } catch (e) {
    setMsg("profile-msg", e.message, "err");
  }
}

async function changePassword(event) {
  event.preventDefault();
  setMsg("password-msg", "");
  const current = $("pw-current").value;
  const next = $("pw-new").value;
  if (!current) return setMsg("password-msg", "Enter your current password.", "err");
  if (next.length < 8) return setMsg("password-msg", "The new password must be at least 8 characters.", "err");
  if (next !== $("pw-new2").value) return setMsg("password-msg", "The new passwords do not match.", "err");
  try {
    await api("/api/me/password", { method: "POST", body: { currentPassword: current, newPassword: next } });
    for (const id of ["pw-current", "pw-new", "pw-new2"]) $(id).value = "";
    setMsg("password-msg", "Password changed.", "ok");
  } catch (e) {
    setMsg("password-msg", e.message, "err");
  }
}

function saveLlm(event) {
  event.preventDefault();
  const settings = {
    preset: $("llm-preset").value,
    name: $("llm-name").value.trim(),
    baseUrl: $("llm-base").value.trim().replace(/\/+$/, ""),
    model: $("llm-model").value.trim(),
    apiKey: $("llm-key").value.trim(),
    remember: $("llm-remember").checked,
  };
  const printable = /^[\x20-\x7E]*$/; // значения уходят в HTTP-заголовки: только обычные ASCII-символы
  if (![settings.baseUrl, settings.model, settings.apiKey].every((v) => printable.test(v))) {
    return setMsg("llm-msg", "Key, model and URL may only contain standard characters (no spaces or non-English letters).", "err");
  }
  if (settings.baseUrl && !/^https:\/\//i.test(settings.baseUrl)) {
    return setMsg("llm-msg", "The API base URL must start with https://", "err");
  }
  if (/\s/.test(settings.apiKey) || /\s/.test(settings.model)) {
    return setMsg("llm-msg", "The key and the model name cannot contain spaces.", "err");
  }
  saveLlmSettings(settings);
  renderPill();
  setMsg("llm-msg", settings.apiKey ? "Connection saved." : "Saved. Add an API key to start chatting.", "ok");
}

function applyPreset() {
  const preset = PRESETS[$("llm-preset").value];
  $("llm-base").value = preset.baseUrl;
  $("llm-model").value = preset.model;
}

// ================================================================ подключение обработчиков

function bind() {
  $("tab-login").addEventListener("click", () => setAuthMode("login"));
  $("tab-register").addEventListener("click", () => setAuthMode("register"));
  $("auth-form").addEventListener("submit", submitAuth);

  document.querySelectorAll(".toggle-pass").forEach((button) => {
    button.addEventListener("click", () => {
      const input = $(button.dataset.target);
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.textContent = show ? "Hide" : "Show";
    });
  });

  $("logout-btn").addEventListener("click", logout);
  $("settings-btn").addEventListener("click", openSettings);
  $("llm-pill").addEventListener("click", openSettings);
  $("nav-chat").addEventListener("click", () => showTab("chat"));
  $("nav-analytics").addEventListener("click", () => showTab("analytics"));

  $("new-chat-btn").addEventListener("click", async () => {
    notice("");
    try {
      const chat = await api("/api/chats", { method: "POST", body: {} });
      await loadChats();
      showTab("chat");
      await openChat(chat.id);
      $("message-input").focus();
    } catch (e) { notice(e.message); }
  });

  $("import-btn").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", (event) => importChat(event.target.files[0]));

  $("message-form").addEventListener("submit", sendMessage);
  $("message-input").addEventListener("input", autoGrow);
  $("message-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      $("message-form").requestSubmit();
    }
  });

  $("chat-menu").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (button) onMenuAction(button.dataset.action);
  });
  document.addEventListener("click", (event) => {
    if (!$("chat-menu").hidden && !event.target.closest("#chat-menu")) closeMenu();
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenu(); });
  window.addEventListener("resize", closeMenu);
  $("chat-list").addEventListener("scroll", closeMenu);

  $("profile-form").addEventListener("submit", saveProfile);
  $("password-form").addEventListener("submit", changePassword);
  $("llm-form").addEventListener("submit", saveLlm);
  $("llm-preset").addEventListener("change", applyPreset);
  $("llm-clear").addEventListener("click", () => {
    forgetLlmKey();
    $("llm-key").value = "";
    $("llm-remember").checked = false;
    renderPill();
    setMsg("llm-msg", "The API key was removed from this browser.", "ok");
  });
}

setUnauthorizedHandler(logout);
bind();
setAuthMode("login");

if (session.token) {
  showApp().catch((e) => {
    if (!(e instanceof ApiError) || e.status === 401) logout();
    else { logout(); $("auth-error").textContent = e.message; }
  });
}
