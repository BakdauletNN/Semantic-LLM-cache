# Semantic LLM Cache Gateway

A ChatGPT-style web app that sits between you and a paid LLM API and **saves tokens**.
Bring your own API key; the gateway answers repeated and similar questions from a
semantic cache and keeps prompts small instead of re-sending the whole chat history.

## Why

A normal chat re-sends the entire conversation on every message, so the cost grows with
each turn, and the same question asked twice is paid for twice. This gateway:

1. **Answers exact repeats from the cache** (0 tokens).
2. **Answers paraphrases from the cache** (semantic match on pgvector).
3. **Keeps prompts small**: it stores the facts of the conversation as *slots*
   (brand, budget, colour, ...) and sends only the slots plus the new message,
   not the full history.

Every answer is stored with its `source` (`llm` / `cache`), `tokens_used` and
`tokens_saved`, and the Analytics tab charts them.

## Architecture

```mermaid
flowchart LR
    B[Browser<br/>plain JS] -->|REST + JWT| G[Gateway<br/>Spring Boot]
    G -->|gRPC| A[AI service<br/>Python]
    G --> P[(PostgreSQL<br/>+ pgvector)]
    A --> P
    A -->|user's own API key| L[Gemini API]
    G -.metrics.-> M[Prometheus / Grafana]
    A -.metrics.-> M
```

| Part | Tech | Responsibility |
|---|---|---|
| `gateway/` | Java 21, Spring Boot, Spring Security, JWT, Flyway | Users, chats, messages, analytics, REST API, static web UI |
| `ai/` | Python, FastAPI, gRPC, LangChain, sentence-transformers, scikit-learn | Embeddings, semantic cache, slots, LLM calls |
| `proto/` | Protocol Buffers | The gRPC contract between Java and Python |
| `observability/` | Prometheus, Grafana | Cache hit rate, tokens used and saved |

## How a message is handled

1. **Exact match**: same normalized text, same slots, same model, same API key (hash) -> cached answer.
2. **Semantic match**: nearest earlier question by embedding with similarity >= 0.90 and no
   conflicting value (numbers, ids, colours) -> cached answer.
3. **Miss**: one LLM call with the known slots and the new message. The model returns the
   answer and any new slot values (structured output); both are stored.

Tokens saved: for a cache hit, what the skipped call cost; for an LLM call, an estimate of the
history an ordinary chat would have re-sent minus the slots we sent instead.

## Privacy and security

- **Bring your own key.** The key travels in a request header (`X-LLM-Key`) and is never stored
  on the server. Cache entries are isolated per user, chat, model and a SHA-256 hash of the key.
- Passwords are hashed with BCrypt; sessions are stateless JWT.
- Custom LLM base URLs are checked against SSRF (https only, no private or local addresses).
- CSV export neutralises spreadsheet formula injection.

## Run it

Requirements: Docker (with Compose).

```bash
docker-compose up --build
```

| URL | What |
|---|---|
| http://localhost:8080 | The app |
| http://localhost:3000 | Grafana (admin / admin) |
| http://localhost:9091 | Prometheus |

Open the app, create an account, then **Settings -> LLM connection** and paste your Gemini API key
(a free key from Google AI Studio is enough).

### Local development

```bash
docker-compose up -d postgres redis

# AI service
cd ai
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m grpc_tools.protoc -I../proto --python_out=. --grpc_python_out=. ../proto/semantic.proto
uvicorn app.main:app --port 8000

# Gateway (new terminal)
cd gateway
AI_MODE=python ./mvnw spring-boot:run
```

Without `AI_MODE=python` the gateway uses a stub that just echoes your message.

### Tests

```bash
docker-compose up -d postgres        # tests use the llmcache_test database
cd gateway && ./mvnw test
```

## Limitations

- Only Gemini models are supported by the AI service for now.
- "Partial answers" (editing a cached answer when one value changes) are implemented but
  **off by default** (`AI_PARTIAL_ENABLED`): they send the old answer to the model and measured
  *more* expensive than a fresh answer.
- The history saving is an estimate (about 4 characters per token for English, 2 for Cyrillic).
- The similarity threshold (0.90) was tuned by hand on a small example set.