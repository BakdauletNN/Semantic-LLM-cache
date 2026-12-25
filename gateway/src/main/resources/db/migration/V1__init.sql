-- Пользователи. password_hash может быть пустым, если человек входит только через Google.
CREATE TABLE users (
    id            BIGSERIAL PRIMARY KEY,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255),
    google_id     VARCHAR(255) UNIQUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Чаты (левая панель интерфейса).
CREATE TABLE chats (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      VARCHAR(255) NOT NULL DEFAULT 'New chat',
    archived   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_chats_user_id ON chats (user_id);

-- Сообщения. source и tokens_saved заполняются для ответов ИИ:
-- откуда пришёл ответ (llm / cache / partial) и сколько токенов сэкономили.
-- Именно из этих колонок потом строится вкладка "Аналитика".
CREATE TABLE messages (
    id           BIGSERIAL PRIMARY KEY,
    chat_id      BIGINT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role         VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant')),
    content      TEXT NOT NULL,
    source       VARCHAR(20) CHECK (source IN ('llm', 'cache', 'partial')),
    tokens_used  INTEGER NOT NULL DEFAULT 0,
    tokens_saved INTEGER NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_messages_chat_id ON messages (chat_id, created_at);

-- Состояние диалога: какие слоты (марка, цвет, бюджет...) уже известны.
-- Нужно, чтобы понять, что изменилось в новом сообщении.
CREATE TABLE chat_slots (
    chat_id    BIGINT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    slots      JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
