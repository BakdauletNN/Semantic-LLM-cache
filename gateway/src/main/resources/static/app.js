const TOKEN_KEY = "token";
let currentChatId = null;

const $ = (id) => document.getElementById(id);

// Единая функция для всех запросов к нашему API
async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers["Authorization"] = "Bearer " + token;

  const response = await fetch(path, { ...options, headers });

  if (response.status === 401 && token) {
    logout();
    throw new Error("Сессия истекла, войдите снова");
  }
  if (response.status === 400) {
    throw new Error("Проверьте введённые данные");
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error((data && data.error) || "Ошибка " + response.status);
  }
  return data;
}

// ---------- Вход и регистрация ----------

async function login(email, password) {
  const data = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  localStorage.setItem(TOKEN_KEY, data.accessToken);
  await showApp();
}

async function register(email, password) {
  await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  await login(email, password);
}

function logout() {
  localStorage.removeItem(TOKEN_KEY);
  currentChatId = null;
  $("app-view").hidden = true;
  $("auth-view").hidden = false;
}

async function showApp() {
  const me = await api("/api/me");
  $("user-email").textContent = me.email;
  $("auth-view").hidden = true;
  $("app-view").hidden = false;
  $("messages").replaceChildren();
  await loadChats();
}

// ---------- Чаты ----------

async function loadChats() {
  const chats = await api("/api/chats");
  const list = $("chat-list");
  list.replaceChildren();

  for (const chat of chats) {
    const li = document.createElement("li");
    if (chat.id === currentChatId) li.classList.add("active");
    li.addEventListener("click", () => openChat(chat.id));

    const title = document.createElement("span");
    title.textContent = chat.title;

    const rename = document.createElement("button");
    rename.textContent = "✎";
    rename.className = "icon";
    rename.title = "Переименовать";
    rename.addEventListener("click", (event) => {
      event.stopPropagation();
      renameChat(chat);
    });

    const remove = document.createElement("button");
    remove.textContent = "✕";
    remove.className = "icon";
    remove.title = "Удалить";
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteChat(chat);
    });

    li.append(title, rename, remove);
    list.appendChild(li);
  }
}

async function renameChat(chat) {
  const title = prompt("Новое название чата", chat.title);
  if (title === null || !title.trim()) return;
  try {
    await api("/api/chats/" + chat.id, {
      method: "PATCH",
      body: JSON.stringify({ title: title.trim() }),
    });
    await loadChats();
  } catch (e) {
    showError("app-error", e);
  }
}

async function deleteChat(chat) {
  if (!confirm("Удалить чат «" + chat.title + "»?")) return;
  try {
    await api("/api/chats/" + chat.id, { method: "DELETE" });
    if (currentChatId === chat.id) {
      currentChatId = null;
      $("messages").replaceChildren();
    }
    await loadChats();
  } catch (e) {
    showError("app-error", e);
  }
}

async function openChat(chatId) {
  currentChatId = chatId;
  await loadChats();
  const messages = await api("/api/chats/" + chatId + "/messages");
  renderMessages(messages);
}

function renderMessages(messages) {
  const box = $("messages");
  box.replaceChildren();

  for (const m of messages) {
    const div = document.createElement("div");
    div.className = "msg " + m.role;
    div.textContent = m.content;

    if (m.role === "assistant") {
      const meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = "источник: " + m.source +
        " · токенов: " + m.tokensUsed + " · сэкономлено: " + m.tokensSaved;
      div.appendChild(meta);
    }
    box.appendChild(div);
  }
  box.scrollTop = box.scrollHeight;
}

// ---------- Обработчики событий ----------

function showError(elementId, error) {
  $(elementId).textContent = error.message;
}

$("login-btn").addEventListener("click", async () => {
  $("auth-error").textContent = "";
  try {
    await login($("email").value, $("password").value);
  } catch (e) {
    showError("auth-error", e);
  }
});

$("register-btn").addEventListener("click", async () => {
  $("auth-error").textContent = "";
  try {
    await register($("email").value, $("password").value);
  } catch (e) {
    showError("auth-error", e);
  }
});

$("logout-btn").addEventListener("click", logout);

$("new-chat-btn").addEventListener("click", async () => {
  $("app-error").textContent = "";
  try {
    const chat = await api("/api/chats", { method: "POST", body: JSON.stringify({}) });
    await openChat(chat.id);
  } catch (e) {
    showError("app-error", e);
  }
});

$("message-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("app-error").textContent = "";

  const input = $("message-input");
  const content = input.value.trim();
  if (!content) return;
  if (currentChatId === null) {
    $("app-error").textContent = "Сначала выберите или создайте чат";
    return;
  }

  try {
    input.value = "";
    await api("/api/chats/" + currentChatId + "/messages", {
      method: "POST",
      body: JSON.stringify({ content }),
    });
    await openChat(currentChatId);
  } catch (e) {
    showError("app-error", e);
  }
});

// ---------- Старт страницы ----------

if (localStorage.getItem(TOKEN_KEY)) {
  showApp().catch(logout);
}