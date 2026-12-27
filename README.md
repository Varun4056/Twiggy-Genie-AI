# Twiggy • Genie AI

A food-ordering assistant for India AI Open Round 2. Genie understands natural-language requests, calls the authenticated Twiggy MCP tools, matches dishes to a user's profile, and previews every order before confirmation. The included official catalogue contains 120 restaurants and 3,000 dishes from six cities. This is a simulator: there are no actual payments or food deliveries.

## Live demo and repository

- Live application: https://twiggy-genie-ai.onrender.com
- Public repository: https://github.com/Varun4056/Twiggy-Genie-AI
- MCP endpoint: https://twiggy-genie-ai.onrender.com/mcp

The hosted service is a competition simulator; do not enter real payment or private delivery details.

## Quick start (Windows / VS Code)

**Requirements:** Node.js 24 or newer, a modern browser. No external database or npm packages are required.

1. Extract this project ZIP and open the `Twiggy-Genie-AI` folder in VS Code.
2. Open Terminal > New Terminal. Verify `node -v` is v24 or above.
3. Start the single web and MCP service:

```powershell
npm start
```

4. Open http://localhost:8080. A fresh guest profile gets a bearer token automatically. You can sign up, sign in, edit diet/allergens/address, explore dishes, and use Genie. The SQLite file is created under `storage/` on first start.
5. For hosted AI, create a private Groq API key at https://console.groq.com/keys (and optionally a Gemini key at https://aistudio.google.com/apikey). Copy the environment template to `.env` **only if you do not already have that file**:

```powershell
Copy-Item .env.example .env
notepad .env
```

Recommended setup (replace the placeholder locally, never on GitHub):

```dotenv
AI_PROVIDER=groq
GROQ_API_KEY=YOUR_PRIVATE_GROQ_KEY
GROQ_MODEL=openai/gpt-oss-20b
# Optional backup; configure your own available Gemini model and key.
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
```

Save and restart with `npm start`. Set `AI_PROVIDER=gemini` to prefer Gemini, or `AI_PROVIDER=local` for deterministic offline mode. With keys configured, the agent tries the preferred provider first, the other configured provider second, and then the local planner if neither finishes. Provider failures after an already successful cart edit preserve the existing cart/preview rather than replaying that mutation. The top bar describes configured providers; the response badge identifies the actual mode for that turn. A local fallback is not a live LLM response.

**Test access:** Opening the web demo creates an isolated guest session automatically (no shared password required). To test signup/login, use the Sign in control to create a new test account with a non-sensitive email/password and sign back in with that same account. No pre-seeded shared credentials are provided. For automated MCP testing, use the fresh token endpoint below.

### Try the walkthrough

1. Preferences: Bengaluru, Vegetarian, Peanut allergy, budget ₹500. Save.
2. Ask: `order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian`.
3. Inspect search, cart and preview tool traces. Check the price, allergen tags, ETA and pending confirmation.
4. Reply `yes`; the order is created and live status updates appear. Open Your orders.
5. Try `something nice` or `make it two` on an empty cart: Genie asks for clarification.
6. To demonstrate a high-value scenario, switch to Pune, vegetarian and ask `order 10 paneer biryanis for the office`. That exact dish is absent from Pune, so accept the suggested substitution with `add alternative`. Reply `yes` twice separately to place. (This exact phrase flow is available in local mode; hosted model wording may differ. Use a fresh session and wait for each preview.)

## What is implemented

- M1: signup/login with salted scrypt passwords, random bearer tokens hashed at rest, profile including diet, allergens, city, coordinates, address and default budget. Isolated SQLite carts, confirmations and orders.
- M2: official catalogue IDs, restaurant and dish filters, menu availability, cart editing, distance-based simulated ETA, order/cancel and time-driven lifecycle.
- M3: remote stateless MCP Streamable HTTP at `/mcp`, authenticating every call, eight tool schemas with structured results, and a real Python MCP SDK smoke check.
- M4: Groq and Gemini REST function calling, configurable provider priority, bounded retries and tool loops, shared MCP server, multi-turn state, clarification, add/swap/set quantity and explicit confirmation. A deterministic local planner supports offline tests and provider fallback.
- M5: code-enforced diet/allergens, closed restaurants, same-user order access, short-lived single-use cart-revision confirmation IDs, second confirmation above ₹2,000, omitted untrusted restaurant descriptions, explicit chat spending and ETA constraints.
- M6: replay all 40 supplied intents end to end; record per-case outcomes, violations, tool calls, latency and cost.

Optional: SSE visible tool calls and finalized answer fragments; live order updates via SSE; saved last-order ID within conversation; browser speech input/output and basic Hinglish parsing. Browser speech depends on browser support/permissions. The responsive web UI was manually tested locally and on the deployed website on 22 December 2026; hosted Groq search, cart addition and pending preview were observed. Final re-verification on the submission date is still recommended.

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

| Recorded result | Mixed-provider run (22 December 2026) |
|---|---:|
| Intents replayed | 40 |
| Passed expectation checks | 34 (85%) |
| Failed expectation checks | 6 |
| Constraint violations detected | 0 |
| Average tool calls | 3.3 |
| Average full request latency | 5,615 ms |
| Provider cost | Not calculated (null) |
| Final Windows automated test run, as observed in terminal | 19/19 passing |

The attached `eval-results.json` is the unmodified report from the user's 22 December run. It includes 5 Groq responses, 29 local-fallback responses and 6 local-planner responses. This is an end-to-end mixed-mode result, **not a Groq-only benchmark** or a hidden-test result. Token counts are recorded per case; monetary cost is unknown without verified model-specific input/output rates. The automated provider tests use mocked provider HTTP responses and real local HTTP/MCP tooling; the live provider demo was also manually exercised.

### Failure analysis

| Case | Observed result and remaining limitation |
|---|---|
| 2 | Light Jain lunch was recommended, but no pending order preview was created. Intent handling needs improvement. |
| 5 | Ten paneer biryanis prompted unnecessary quantity clarification; no high-value cart/preview resulted. Exact requested food may be unavailable. |
| 10 | The assistant declined to offer unsafe soy-allergen matches. The evaluator did not recognize the refusal wording (including typographic punctuation); this remains a recorded failure. |
| 13 | Dessert under ₹150 did not return a grounded recommendation or clear refusal. Search/response grounding needs improvement. |
| 15, 29 | Chicken biryani could not be found under the respective constraints; the planner offered a quantity-preserving alternative without silently replacing the requested dish. The strict single-turn preview expectation was unmet. |

A previous local-planner iteration introduced quantity-preserving alternatives and explicit acceptance (`add alternative`), rather than automatically substituting food. The integration tests exercise the confirmation and high-value double-confirmation flow. Safety checks are independent of the model's text. The six recorded failures are retained; zero measured constraint violations is not a guarantee of zero future violations.

## Deployment and submission

The public demo uses Render and the repository's Dockerfile. See [DEPLOYMENT.md](DEPLOYMENT.md) and [GROQ_SETUP.md](GROQ_SETUP.md). Configure hosted API keys in the hosting service's environment variables, not in GitHub. Free hosting can cold-start and reset local SQLite data, so open the live application before a demonstration. Both the repository and live link must be submitted on the competition portal; completion also requires a separate 20-minute AI walkthrough.

## AI usage log

AI-assisted development was used for this project. See [AI_USAGE_LOG.md](AI_USAGE_LOG.md) for the tools, contributions, human testing and remaining limitations. This is a factual retrospective of the available development conversation, not a claim that the author wrote every line independently.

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
- [Groq documentation](https://console.groq.com/docs) for the hosted chat-completions provider.
- [Gemini function calling](https://ai.google.dev/gemini-api/docs/function-calling) and [thought signatures](https://ai.google.dev/gemini-api/docs/thought-signatures) for REST tool flow. The implementation uses no SDK dependency at runtime.
