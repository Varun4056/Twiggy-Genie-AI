# Architecture

## System diagram

```mermaid
flowchart TD
  U[User / browser] --> A[Signup / profile / bearer token]
  U -->|SSE chat request| G[Genie orchestrator]
  U -->|REST cart and catalogue| C[Commerce service]
  G <-->|Function calls / results| L[Groq primary / Gemini backup]
  G -->|When providers unavailable or verified actions| F[Deterministic local planner]
  F -->|Same authenticated tools| MCP
  G -->|Authenticated JSON-RPC| MCP[Streamable HTTP /mcp]
  X[External MCP client] -->|Bearer token| MCP
  MCP --> C
  C --> D[(SQLite: users, carts, confirmations, orders)]
  C --> S[Official JSON catalogue]
  D -->|Time-based lifecycle| T[SSE order updates]
  T --> U
```

## Module responsibilities

| Path | Responsibility |
|---|---|
| src/server.js | HTTP endpoints, static UI, auth, SSE, stream routing |
| src/store.js | Dataset indices, SQLite schema, credential hashing, scoped sessions and transactions |
| src/commerce.js | Domain rules, Haversine ETA, filters, cart edits, confirmation and orders |
| src/mcp.js | Typed tool catalogue, argument validation, dispatcher, JSON-RPC server and internal client |
| src/agent.js | Natural-language extraction, Groq/Gemini function loops, bounded retries, deterministic fallback, confirmation gate |
| public/ | Responsive chat, search, tool traces, cart, profile and orders |
| scripts/ | HTTP client, replay evaluation, MCP SDK smoke test |
| tests/ | Integration/security, provider-contract tests |
| data/ | Original dataset JSON files and supplied documentation |

## Core data model

```mermaid
erDiagram
  USERS ||--o{ TOKENS : owns
  USERS ||--|| CARTS : owns
  USERS ||--o{ CONFIRMATIONS : owns
  USERS ||--o{ ORDERS : owns
  USERS ||--o| SESSIONS : owns
  USERS {
    text id PK
    text email UK
    text name
    text password
    text profile
  }
  TOKENS {
    text hash PK
    text user_id FK
    int expires
  }
  CARTS {
    text user_id PK
    text items
    int revision
  }
  CONFIRMATIONS {
    text id PK
    text user_id FK
    int revision
    int expires
    int stage
    int total
  }
  ORDERS {
    text id PK
    text user_id FK
    text payload
    int created
    int cancelled
  }
  SESSIONS {
    text user_id PK
    text state
  }
```

Restaurants and dishes are immutable JSON records, loaded/indexed in memory. Cart stores only canonical dish ID and quantity; current price, totals, eligibility, and ETA are computed server-side.

## Chat and confirmation

```mermaid
flowchart TD
  I[User input] --> Q{Clear explicit yes?}
  Q -->|No| M{Ambiguous?}
  M -->|Yes| ASK[Ask one question]
  M -->|No| TOOL[Search / edit using shared MCP tools]
  TOOL --> P[preview_order]
  P --> WAIT[Return grounded total and wait]
  Q -->|Yes| CHECK{Valid pending ID?}
  CHECK -->|No| ASK
  CHECK -->|Yes| VALID[Revalidate user, expiry, cart revision, totals, safety]
  VALID --> LARGE{Above ₹2000 and first stage?}
  LARGE -->|Yes| SECOND[Issue new second-confirmation ID; no order]
  SECOND --> WAIT
  LARGE -->|No| CREATE[Atomic order creation and invalidate cart / confirmation]
  CREATE --> TRACK[Lifecycle simulator and SSE updates]
```

Confirmation IDs are random, bound to user/cart revision/price, expire after five minutes and are invalidated on edit, profile change or successful order placement. A high-value first attempt rotates the ID without creating an order. The web orchestrator excludes place_order and cancel_order from the model's function declarations, and only an explicit yes in a later chat can invoke it. External MCP clients receive the protocol contract and must request the user's approval before passing the token.

## Hosted provider reliability

The deployment prefers Groq (`AI_PROVIDER=groq`, `GROQ_MODEL=openai/gpt-oss-20b`) and can use a configured Gemini model as backup. The order is configurable. Each provider uses a bounded function-call loop and request/turn deadlines. Selected temporary HTTP failures may be retried; a repeated status or non-retryable error can trigger failover. Read-only duplicate calls can reuse their results. After an already successful cart mutation, failure handling previews the existing cart instead of replaying that mutation through another provider. Local-planner and fallback responses have distinct UI labels. Explicit confirmation is handled by code, not the LLM.

## Guardrails

- Per-user token verified at every protected API and MCP request; user IDs are obtained from tokens, never arguments.
- Diet (Veg/Jain/Eggetarian/Nonveg) and allergen intersection checked at search, add, preview and place.
- Closed restaurant and delivery city checked on every mutation; invalid quantities rejected; prices derived from catalogue.
- Active explicit chat constraints are passed internally to the MCP dispatcher using a randomly generated server-only secret. The LLM cannot relax these via tool arguments.
- Default saved budget is a warning preference. The user can knowingly order above it, while a hard requested budget is enforced in the chat pipeline.
- Restaurant description data omitted entirely; exact original data retained for reproducibility. Address comes only from the verified profile.
- Hosted provider prompts include the city, diet, allergen preferences, budget, conversation history and active constraints. Tool results are compacted and direct delivery_address and confirmation_id fields are removed before forwarding them to a model. User chat can still contain personal information; avoid real private addresses and payment details in this simulator.
- Passwords use salted scrypt; tokens use 32 random bytes and DB holds their SHA-256 digest. All SQL queries involving user data use prepared statements. Profile change clears cart and pending state.

## Simulator tradeoffs

ETA: dish preparation + ceil(haversine distance / 25 km/h × 60) + 3 min handling. Order statuses advance by elapsed time (default 15 seconds per stage), so restarts preserve status if DB is persisted. There are no real payments or dispatches. Single-process transactional SQLite prevents concurrent reuse of confirmation IDs. External hosted production should add per-account/edge rate limits, audit records, HTTPS, durable persistence, stricter secrets management and distributed locks.
