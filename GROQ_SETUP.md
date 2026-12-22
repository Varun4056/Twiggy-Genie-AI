# Twiggy Genie AI — Groq + Gemini provider update

This is a patch for your existing Twiggy Genie AI project, not a standalone project. It is based on your uploaded Cursor-updated agent.js, server(2).js, and app.js.

## 1. Install the patch on Windows

1. In VS Code terminal, stop the old server with Ctrl+C.
2. Extract Twiggy-Genie-AI-Groq-Update.zip into a separate temporary folder.
3. Back up the original source files below, then copy the extracted folders into your actual project root (the folder that contains package.json):
   C:\Varunchoudharydoc\Twiggy\Twiggy-Genie-AI\Twiggy-Genie-AI
4. Merge the src, public and tests folders; replace only the files listed here:
   - src/agent.js
   - src/server.js
   - public/app.js
   - tests/groq-provider.test.js (new)
   - .env.example (optional template only)
5. Keep the existing .env, package.json, HTML, CSS, catalogue and other files.

## 2. Configure a private API key

Go to https://console.groq.com/keys, sign in and create an API key. In the inner project terminal, run:
```powershell
notepad .env
```
Add or update these three lines (replace the placeholder with your own key):
```dotenv
AI_PROVIDER=groq
GROQ_API_KEY=PASTE_YOUR_GROQ_KEY_HERE
GROQ_MODEL=openai/gpt-oss-20b
```
Leave your existing Gemini API key and model unchanged. Do not duplicate the variables. Save the file. Never share or commit your .env or API key. Check Groq's applicable limits on your account.

With AI_PROVIDER=groq, the agent tries Groq first, then Gemini if configured, then the local planner. It does not replay a provider after a successful cart mutation. AI_PROVIDER=gemini reverses the hosted provider priority; AI_PROVIDER=local disables hosted model calls.

## 3. Run and test

In the VS Code PowerShell terminal:
```powershell
cd "C:\Varunchoudharydoc\Twiggy\Twiggy-Genie-AI\Twiggy-Genie-AI"
npm test
npm start
```
Open http://localhost:8080 and press Ctrl+F5. Start a new chat and use:
- Suggest a vegetarian dosa under ₹350.
- Order a vegetarian masala dosa under ₹350.
- Review my order.
- yes

Use the actual simulated order flow. The header reports configured providers, not proof of a successful model call. Look for the "Live Groq" response label and a successful search_restaurants trace. The fallback label is honest; if the provider returns an error, the local planner still works.

## Verification in the patch test environment

- 16/16 automated tests passed (including four new provider tests with simulated HTTP provider responses and real local MCP tools).
- MCP handshake, eight-tool listing, menu and filtered search check passed.
- Local-only sample intent evaluation: 37/40 passed with zero recorded constraint violations. Cases #5, #15 and #29 could not find the requested exact food for the selected location/constraints; the planner asked before substituting. Do not change the evaluator or silently substitute to inflate results.
- Live Groq, live Gemini, full Cursor-updated project files and your Windows environment were not available to verify here. Run the tests on your actual project before submission.

No new npm dependency is needed. This patch intentionally does not replace your package.json, .env, HTML, CSS or other Cursor changes.
