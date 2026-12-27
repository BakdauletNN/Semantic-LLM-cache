# Semantic LLM Cache Gateway
 
https://github.com/BakdauletNN/Semantic-LLM-cache/actions/workflows/ci.yml/badge.svg


 
A ChatGPT-style web app that sits between a user and a paid LLM API. The long-term goal is to **save tokens**: if a new message means the same as an earlier one, reuse the earlier answer instead of paying for a new LLM call. If only one detail changed (for example, only the colour of a car), ask the LLM only about that detail.
 
> **Status:** Java backend, web UI, Python AI service, pgvector semantic cache, LangChain structured slot updates, and a scikit-learn shadow classifier are wired together.
 
## What works today
 
- Registration and login (BCrypt password hashes, stateless JWT authentication)
- Chats per user: create, list, rename, archive (soft delete), automatic title from the first message
- Messages with `source` (`llm` / `cache` / `partial`) and token counters in the database, ready for analytics
- Exact and sufficiently similar questions can reuse earlier answers; cache rows are isolated by user, API key, and model
- Cache hits report zero newly used tokens and the previous request's token count as saved
- Strict data isolation: a user can never read or write another user's chats
- Simple web UI served by the backend (vanilla HTML/CSS/JS)
- Flyway migrations, Dockerfile, one-command start with Docker Compose
- Unit and integration tests, run automatically in GitHub Actions
 
## Architecture
 
```mermaid
flowchart LR
    Browser["Browser (HTML/JS)"] -->|REST + JWT| Gateway["Gateway (Spring Boot)"]
    Gateway -->|JPA, Flyway| PG[("PostgreSQL + pgvector")]
    Browser -->|gRPC-Web + JWT| Envoy["Envoy proxy"]
    Envoy -->|HTTP/2 gRPC| Gateway
    Gateway -->|gRPC + protobuf| AI["AI service (Python, FastAPI)"]
    AI --> Cache[("PostgreSQL + pgvector semantic cache")]
    Prometheus["Prometheus"] --> Gateway
    Prometheus --> AI
    Grafana["Grafana"] --> Prometheus
```
 
The gateway talks to the LLM through the `LlmClient` interface. Docker Compose selects the Python-backed client; running the gateway directly defaults to the echo stub unless `AI_MODE=python` is set.
 
## Tech stack
 
| Area | Technology |
|---|---|
| Backend | Java 21, Spring Boot 4, Spring Web, Spring Data JPA, Spring Security |
| Auth | JWT (jjwt), BCrypt |
| Database | PostgreSQL 16 with pgvector, Flyway migrations |
| Infrastructure | Docker, Docker Compose, GitHub Actions |
| Tests | JUnit 5, Mockito, AssertJ, MockMvc |
| AI service | Python, FastAPI, Gemini API |
| Response cache | Local multilingual Sentence Transformers embeddings, pgvector cosine similarity |
| RPC | Protobuf gRPC between Java and Python; browser gRPC-Web through Envoy |
| Observability | Prometheus metrics, Grafana dashboard |
 
## Quick start
 
Requirements: Docker with Compose.
 
```bash
docker-compose up -d --build
```
 
Open http://localhost:8080 and register a new account. The browser sends chat messages through gRPC-Web at `localhost:8081`; Envoy forwards them to the authenticated Java gRPC service.
Enter your Gemini API key in the field below the message box. The key is used for the request and is not saved by the app. Repeating the same or a sufficiently similar question with the same account, key, and model can return a cached answer without another Gemini call. If a close match changes a recognized value such as a number, model identifier, or color, LangChain receives the prior answer, saved slots, and only the new message to produce a focused update; token usage for that model call is still counted normally. The initial cosine-similarity threshold is configurable with `AI_CACHE_SIMILARITY_THRESHOLD` (default `0.90`). The scikit-learn classifier is in shadow mode: its probability is logged but does not decide cache hits until the seed examples in `ai/data/cache_match_examples.csv` are reviewed and evaluated. Structured slot updates are returned with the LangChain Gemini answer and saved per chat.
 
Useful commands:
 
```bash
docker-compose logs -f gateway ai # application and AI service logs
docker-compose down              # stop (data is kept)
```
 
### Run from the IDE
 
```bash
docker-compose up -d postgres redis ai envoy-ide
cd gateway/ui
npm ci && npm run build
cd ..
AI_MODE=python ./mvnw spring-boot:run
```

`envoy-ide` forwards the browser's gRPC-Web calls to the Java process on the host. For the full Docker deployment, use the regular `envoy` service, which forwards to the gateway container.
 
Without Docker for the app, the database is available on `localhost:5433`. AI gRPC is bound to `127.0.0.1:50051`; the browser uses the Envoy endpoint at `localhost:8081`.
The AI service is available at `localhost:8000`; the embedding model persists in the `ai-models` Docker volume, while cache entries live in PostgreSQL. Prometheus is available at `http://localhost:9091`; Grafana is at `http://localhost:3000` (local defaults: `admin` / `admin`; set `GRAFANA_ADMIN_PASSWORD` in `.env` before exposing it beyond localhost).
 
### Run the tests
 
Integration tests use a separate database in the same Postgres container:
 
```bash
docker exec -it llmcache-postgres psql -U llmcache -d llmcache -c "CREATE DATABASE llmcache_test;"
cd gateway
./mvnw test
```
 
## API
 
All endpoints except `/api/auth/**` require the header `Authorization: Bearer <token>`.
 
| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/register` | Create an account |
| POST | `/api/auth/login` | Get a JWT |
| GET | `/api/me` | Current user |
| POST | `/api/chats` | Create a chat |
| GET | `/api/chats` | List my chats |
| PATCH | `/api/chats/{id}` | Rename a chat |
| DELETE | `/api/chats/{id}` | Archive a chat |
| POST | `/api/chats/{id}/messages` | REST-compatible message endpoint |
| GET | `/api/chats/{id}/messages` | Chat history |
 
The browser sends chat messages with gRPC-Web through Envoy using
`semantic.v1.ChatMessageService/SendMessage`. It sends the JWT in
`Authorization: Bearer <token>` and the unsaved Gemini key in `X-LLM-Key`.

Example:
 
```bash
curl -X POST http://localhost:8080/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"me@example.com","password":"password123"}'
```
 
## Project structure
 
```
gateway/                      Spring Boot application
  src/main/java/.../
    controller/               HTTP endpoints
    service/                  business logic
    repository/               database access (Spring Data JPA)
    model/                    JPA entities
    dto/                      request and response objects
    security/                 JWT filter
    config/                   security and password configuration
    llm/                      LlmClient interface, stub, and Python client
    exception/                custom exceptions and global error handler
  src/main/resources/
    db/migration/             Flyway SQL migrations
    static/                   web UI
  src/test/                   unit and integration tests
ai/                           FastAPI service, local embeddings, and pgvector cache
docker-compose.yml            gateway + PostgreSQL + Redis + AI service
```
 
## Design decisions
 
- **Stateless JWT instead of server sessions.** The server stores nothing about logins; the token is signed and has an expiry time.
- **User id comes only from the token.** Endpoints never accept a user id from the request body, so one user cannot act as another. Foreign or missing chats both return `404`, so existence is not leaked.
- **Same error for wrong email and wrong password**, to prevent account enumeration.
- **Soft delete for chats** (`archived = true`), so history is not lost by mistake.
- **No LLM call inside a database transaction.** A real LLM call takes seconds and would hold a database connection.
- **Cache lookup is scoped to account, hashed API key, and both model versions.** API keys themselves are not stored in the cache.
- **Semantic reuse uses a configurable cosine threshold.** A threshold alone is not a calibrated confidence model; validate it on reviewed examples, especially prompts where one slot/value changes.
- **Schema is owned by Flyway.** Hibernate only validates it (`ddl-auto=validate`).
 
## Roadmap
 
- [x] Python AI service (FastAPI): LLM calls with the user's own API key (not stored)
- [x] Semantic cache: multilingual sentence embeddings and pgvector cosine similarity
- [x] Structured slot extraction with saved chat context
- [x] scikit-learn confidence classifier in shadow mode
- [x] gRPC/protobuf between Java and Python plus browser gRPC-Web through Envoy
- [x] Prometheus metrics and Grafana dashboard
- [x] Slot-aware response update for recognized changed values
- [ ] Analytics tab (tokens used and saved, cache hit rate)
- [ ] Google login and password reset
- [ ] Load testing (Locust)
 
