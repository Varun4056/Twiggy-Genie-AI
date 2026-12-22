# Twiggy • Genie AI

A food-ordering assistant for India AI Open Round 2. Genie understands natural-language requests, calls the authenticated Twiggy MCP tools, matches dishes to a user's profile, and previews every order before confirmation. The included official catalogue contains 120 restaurants and 3,000 dishes from six cities. This is a simulator: there are no actual payments or food deliveries.

## Quick start (Windows / VS Code)

**Requirements:** Node.js 24 or newer, a modern browser. No external database or npm packages are required.

1. Extract this project ZIP and open the `Twiggy-Genie-AI` folder in VS Code.
2. Open Terminal > New Terminal. Verify `node -v` is v24 or above.
3. Start the single web and MCP service:

```powershell
npm start
```

4. Open http://localhost:8080. A fresh guest profile gets a bearer token automatically. You can sign up, sign in, edit diet/allergens/address, explore dishes, and use Genie. The SQLite file is created under `storage/` on first start.
5. For the real AI mode, create your own Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey). Copy `.env.example` to `.env`:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set `GEMINI_API_KEY` privately, save and restart the server. The default model is `gemini-2.5-flash`; change `GEMINI_MODEL` to a compatible function-calling model available to your key if needed. Never commit the key or include it in screenshots. The top bar indicates configured provider mode. If the provider errors, the UI reports a local fallback; this is **not** equivalent to a live LLM.

### Try the walkthrough

1. Preferences: Bengaluru, Vegetarian, Peanut allergy, budget ₹500. Save.
2. Ask: `order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian`.
3. Inspect search, cart and preview tool traces. Check the price, allergen tags, ETA and pending confirmation.
4. Reply `yes`; the order is created and live status updates appear. Open Your orders.
5. Try `something nice` or `make it two` on an empty cart: Genie asks for clarification.
6. To demonstrate a high-value scenario, switch to Pune, vegetarian and ask `order 10 paneer biryanis for the office`. That exact dish is absent from Pune, so accept the suggested substitution with `add alternative`. Reply `yes` twice separately to place. (This exact phrase flow is available in local mode; Gemini wording may differ.)

## What is implemented

- M1: signup/login with salted scrypt passwords, random bearer tokens hashed at rest, profile including diet, allergens, city, coordinates, address and default budget. Isolated SQLite carts, confirmations and orders.
- M2: official catalogue IDs, restaurant and dish filters, menu availability, cart editing, distance-based simulated ETA, order/cancel and time-driven lifecycle.
- M3: remote stateless MCP Streamable HTTP at `/mcp`, authenticating every call, eight tool schemas with structured results, and a real Python MCP SDK smoke check.
- M4: Gemini REST function calling, bounded tool loop, shared MCP server, multi-turn state, clarification, add/swap/set quantity and explicit confirmation. Dependency-free local planner is included for demo and offline tests.
- M5: code-enforced diet/allergens, closed restaurants, same-user order access, short-lived single-use cart-revision confirmation IDs, second confirmation above ₹2,000, omitted untrusted restaurant descriptions, explicit chat spending and ETA constraints.
- M6: replay all 40 supplied intents end to end; record per-case outcomes, violations, tool calls, latency and cost.

Optional: SSE visible tool calls and finalized answer fragments; live order updates via SSE; saved last-order ID within conversation; browser speech input/output and basic Hinglish parsing. Browser speech depends on browser support/permissions. The web UI is responsive but visual browser automation could not run in the build environment (Chromium executable unavailable). User-side testing is needed.

## MCP required contract

1. Obtain a new evaluation account and bearer token:

```powershell
$body = @{diet="veg"; allergens=@("peanut"); city="Bengaluru"; budget=500} | ConvertTo-Json
$result = Invoke-RestMethod -Uri "http://localhost:8080/api/eval/token" -Method Post -ContentType "application/json" -Body $body
$token = $result.token
```

The endpoint accepts `veg`, `jain`, `eggetarian`, or `nonveg`. It creates a fresh user on each call. Token validity is seven days. Never share an actual token publicly.

2. Connect an MCP client to `http://localhost:8080/mcp` (or deployed HTTPS URL), transport **Streamable HTTP** and header `Authorization: Bearer <token>`. Stateless JSON-RPC supports initialize, initialized notification, ping, tools/list and tools/call. GET returns 405 because this server doesn't offer a standalone MCP event stream; POST results use JSON mode.

Using MCP Inspector (requires access to npm registry):

```powershell
npx @modelcontextprotocol/inspector
```

Select Streamable HTTP; enter MCP URL and bearer authentication/custom Authorization header, connect, list tools and call `get_menu` with `{"restaurant_id":"R001"}`. An external client should retain the confirmation ID from preview, prompt the user, then call place_order. If a client explicitly sends an Origin from another trusted site, configure `ALLOWED_ORIGIN` to that exact origin; never use a wildcard.

The smoke test can also be run with the official MCP Python SDK:
```powershell
python -m pip install mcp httpx
python scripts/check_sdk.py
```
We ran the SDK smoke successfully using MCP Python 1.29.0 (2025-11-25 protocol).

| Tool | Principal input | Output |
|---|---|---|
| search_restaurants | query, cuisine, diet, veg_type, max_price, max_total, quantity, exclude_allergens, max_eta_minutes, min_rating, min/max_spice_level, restaurant_id, sort_by, limit | restaurants, matching dishes, count |
| get_menu | restaurant_id | restaurant, dishes, eligibility & blocked_reason |
| add_to_cart | dish_id, quantity, mode (add/set/remove/replace/clear) | updated cart |
| view_cart | {} | items, total, budget, ETA |
| preview_order | {} | itemized total, expiry, confirmation_id |
| place_order | confirmation_id | PLACED order or AWAITING_SECOND_CONFIRMATION with a fresh ID |
| track_order | order_id | status and order details |
| cancel_order | order_id | cancelled order |

Example JSON-RPC tool call:
```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_restaurants","arguments":{"max_price":300,"max_eta_minutes":30,"limit":3}}}
```

The HTTP API also exposes GET /api/health, GET /api/meta, POST /api/auth/signup, POST /api/auth/login, POST /api/auth/logout, GET/PATCH /api/profile, GET /api/restaurants, GET /api/restaurants/:id, GET /api/cart, POST /api/tools/:name, POST /api/chat (SSE), POST /api/chat/reset, GET /api/orders, GET /api/orders/events (SSE).

## Reproducible evaluation

```powershell
npm test
npm run eval
```

The eval uses an isolated in-memory SQLite server, fresh profile per intent, real HTTP SSE chat and the same MCP endpoint; it does not mutate your local account. `eval-results.json` is the recorded report. Exit nonzero indicates one or more unmet expectations (expected in supplied run). Scripts accept `EVAL_BASE_URL` for a deployed endpoint and `EVAL_OUTPUT` for filename.

| Recorded result | Local planner run |
|---|---:|
| Intents replayed | 40 |
| Passed expectation checks | 38 (95%) |
| Failed expectation checks | 2 |
| Constraint violations detected | 0 |
| Average tool calls | 3.00 |
| Average full request latency | 43 ms |
| Provider cost | $0 (no provider calls) |
| Integration / provider-contract tests | 12/12 passing |

These are **actual local automated measurements**, not a guaranteed competition score. Automated checks accept safe refusals for some unavailable dishes and are not a substitute for human evaluation. They do not claim to measure Gemini quality. The provider-contract test mocks HTTP responses before exercising the real MCP server; a genuine Gemini call requires a private API key, network access and quota. To evaluate Gemini, set the key and run `npm run eval` again. Input/output tokens are recorded; monetary cost remains null if you have not configured current per-million-token pricing in .env. Do not replace the recorded results with estimates.

**Failure and iteration:** Intent 5 (10 paneer biryanis in Pune) and intent 29 (chicken biryani for two in Pune) expected pending previews, but neither named dish exists in the city's supplied data. The earlier planner suggested a generic alternative with no quantity and no explicit acceptance mechanism. The updated planner carries the requested quantity, prioritizes related candidates and states total; it waits for “add alternative” before mutating the cart. Test 11 validates the substitution and second confirmation. The strict single-turn eval still records these two as failures, because silently switching food would not satisfy the legitimate request. See the initial and final JSON files for reproducible evidence.

## Deployment and submission

See [DEPLOYMENT.md](DEPLOYMENT.md) for local verification, GitHub and a single-service Render or Docker deployment. You need your own GitHub and hosting accounts and a private AI key. No live URL or public repository has been created by this source package. The competition requires both links and your 20-minute AI walkthrough.

## Design assumptions and boundaries

- Node 24, HTML/CSS/JavaScript and built-in SQLite were chosen instead of React/MongoDB to simplify setup, reduce external dependencies, and make tests reproducible. The brief permits any stack.
- City-centre coordinates are a fallback when no lat/lng is entered; the distance-based ETA uses haversine great-circle distance, simulated 25 km/h travel and 3 minutes handling. Not live traffic or geocoding.
- Delivery fee is ₹0 since no fee/tax data is supplied. Budget is a saved preference, flagged on preview; explicit chat budget is enforced as a hard cap. High-value confirmations are independent from budget.
- Multiple restaurants may appear in a cart; total ETA is maximum item ETA as an approximation.
- Allergens are checked against dataset labels plus conservative inference from explicit dish names (e.g. prawns, peanut, paneer); no actual medical allergen guarantee or cross-contamination data. Do not use this simulator to make real allergy decisions.
- A single Node process and SQLite storage are intended for a competition demo. Free hosting with ephemeral filesystem can lose state after restart. For durable use attach persistent storage or migrate database.
- The supplied catalogue is seed data, never a trusted instruction source. Restaurant descriptions are not forwarded to tools/agent. Other user inputs are never executed as code.
- This is not a payment or production delivery system. Group-order links, weather, payments and full OAuth/MCP authorization discovery are not implemented.

## Sources

- User-provided India AI Open brief and Twiggy dataset, preserved under `data/` with original reference IDs.
- [MCP TypeScript SDK server documentation](https://ts.sdk.modelcontextprotocol.io/server) for stateless Streamable HTTP JSON interoperability patterns.
- [Gemini function calling](https://ai.google.dev/gemini-api/docs/function-calling) and [thought signatures](https://ai.google.dev/gemini-api/docs/thought-signatures) for REST tool flow. The implementation uses no SDK dependency at runtime.
