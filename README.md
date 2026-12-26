# Semantic LLM Cache Gateway
 
https://github.com/BakdauletNN/Semantic-LLM-cache/actions/workflows/ci.yml/badge.svg


 
A ChatGPT-style web app that sits between a user and a paid LLM API. The long-term goal is to **save tokens**: if a new message means the same as an earlier one, reuse the earlier answer instead of paying for a new LLM call. If only one detail changed (for example, only the colour of a car), ask the LLM only about that detail.
 
> **Status:** the Java backend and web UI are finished and tested. The Python AI service (LLM calls, semantic cache) is the next stage. For now an echo stub stands in for the LLM.
 
## What works today
 
- Registration and login (BCrypt password hashes, stateless JWT authentication)
- Chats per user: create, list, rename, archive (soft delete), automatic title from the first message
- Messages with `source` (`llm` / `cache` / `partial`) and token counters in the database, ready for analytics
- Strict data isolation: a user can never read or write another user's chats
- Simple web UI served by the backend (vanilla HTML/CSS/JS)
- Flyway migrations, Dockerfile, one-command start with Docker Compose
- Unit and integration tests, run automatically in GitHub Actions
 
## Architecture
 
```mermaid
flowchart LR
    Browser["Browser (HTML/JS)"] -->|REST + JWT| Gateway["Gateway (Spring Boot)"]
    Gateway -->|JPA, Flyway| PG[("PostgreSQL + pgvector")]
    Gateway -.->|planned: REST| AI["AI service (Python, FastAPI)"]
    AI -.->|planned: vector search| PG
    Gateway -.->|planned| Redis[("Redis")]
```
 
Solid lines exist today, dotted lines are planned.
 
The gateway talks to the LLM only through the `LlmClient` interface. Today it is implemented by `StubLlmClient`; the Python service will be plugged in as another implementation without touching the rest of the code.
 
## Tech stack
 
| Area | Technology |
|---|---|
| Backend | Java 21, Spring Boot 4, Spring Web, Spring Data JPA, Spring Security |
| Auth | JWT (jjwt), BCrypt |
| Database | PostgreSQL 16 with pgvector, Flyway migrations |
| Infrastructure | Docker, Docker Compose, GitHub Actions |
| Tests | JUnit 5, Mockito, AssertJ, MockMvc |
| Planned | Python, FastAPI, LangChain, sentence-transformers, Redis |
 
## Quick start
 
Requirements: Docker with Compose.
 
```bash
docker-compose up -d --build
```
 
Open http://localhost:8080 and register a new account.
 
Useful commands:
 
```bash
docker-compose logs -f gateway   # application log
docker-compose down              # stop (data is kept)
```
 
### Run from the IDE
 
```bash
docker-compose up -d postgres redis
cd gateway
./mvnw spring-boot:run
```
 
Without Docker for the app, the database is available on `localhost:5433`.
 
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
| POST | `/api/chats/{id}/messages` | Send a message, get the reply |
| GET | `/api/chats/{id}/messages` | Chat history |
 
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
    llm/                      LlmClient interface and stub implementation
    exception/                custom exceptions and global error handler
  src/main/resources/
    db/migration/             Flyway SQL migrations
    static/                   web UI
  src/test/                   unit and integration tests
docker-compose.yml            gateway + PostgreSQL + Redis
```
 
## Design decisions
 
- **Stateless JWT instead of server sessions.** The server stores nothing about logins; the token is signed and has an expiry time.
- **User id comes only from the token.** Endpoints never accept a user id from the request body, so one user cannot act as another. Foreign or missing chats both return `404`, so existence is not leaked.
- **Same error for wrong email and wrong password**, to prevent account enumeration.
- **Soft delete for chats** (`archived = true`), so history is not lost by mistake.
- **No LLM call inside a database transaction.** A real LLM call takes seconds and would hold a database connection.
- **Schema is owned by Flyway.** Hibernate only validates it (`ddl-auto=validate`).
 
## Roadmap
 
- [ ] Python AI service (FastAPI): LLM calls with the user's own API key (not stored)
- [ ] Semantic cache: sentence embeddings and pgvector similarity search
- [ ] Slot reuse: extract structured parameters and ask the LLM only about changed ones
- [ ] Analytics tab (tokens used and saved, cache hit rate)
- [ ] Google login and password reset
- [ ] Load testing (Locust)
 
