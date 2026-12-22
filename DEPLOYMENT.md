# Deploy and submit

## Before publishing

Run the app on your laptop, create a Gemini key privately, configure .env and confirm the header shows Gemini configured. Ask a food question; check the tool trace and validate the order preview. Run both test scripts with local credentials. Use the browser to test mobile layout, speech (optional), signup/login, cart, order tracking, and clear any demo personal data.

## GitHub (Windows PowerShell)

1. Sign in to GitHub and create a **new public** empty repository called `Twiggy-Genie-AI` after brief unlock. Do not add a README during creation.
2. In VS Code terminal inside this folder:

```powershell
git init
git add .
git status
git commit -m "Build Twiggy Genie AI ordering assistant"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/Twiggy-Genie-AI.git
git push -u origin main
```

Replace YOUR_USERNAME. Verify that `.env`, `storage/`, tokens, personal information, and generated SQLite files are not staged (the .gitignore excludes these). If Git identity is missing, follow Git's prompt to configure your name and email. Use a public repo only for the contest source code.

## One-service hosting example (Render)

Choose a Node 24-capable web-service host; Render is one option. Connect your newly created repository in the hosting dashboard and create a web service. Use a Docker runtime with the provided Dockerfile, or Node runtime with build command `npm install` and start command `npm start`. Set the service environment variables:

- `GEMINI_API_KEY`: your private key, never placed in source control.
- `GEMINI_MODEL`: your compatible tool-calling model, default gemini-2.5-flash.
- `DB_PATH`: SQLite file path. Default `./storage/twiggy.sqlite`. If your plan provides persistent disk, mount it and set DB_PATH to a file on that mount.
- `STATUS_STEP_SECONDS`: 15 (demo lifecycle).
- Let the host supply `PORT`.

Free services may sleep, have quotas, use ephemeral filesystem, or change plan availability. Confirm hosting terms and quota before relying on it. Do not buy a plan without checking price.

Once deployment builds and starts, open the HTTPS URL provided by the host. Check `/health` and then the full UI. The evaluator MCP URL is `https://YOUR-HOST/mcp`; token endpoint is `https://YOUR-HOST/api/eval/token`. Both must live on the root domain you submit.

Validate with the SDK smoke test:
```powershell
$env:BASE_URL="https://YOUR-HOST"
python scripts/check_sdk.py
```

Run deployed evaluation, preferably after checking AI quota:
```powershell
$env:EVAL_BASE_URL="https://YOUR-HOST"
$env:EVAL_OUTPUT="eval-live-results.json"
npm run eval
```
Check and record actual results in README. Do not confuse local planner results with live Gemini results.

## Submit

- GitHub link: your verified new public repo.
- Live link: your tested HTTPS deployment.
- Deadline: Sunday 27 December 2026, 11:59 PM IST. The submission links lock when submitted.
- Within 24 hours after submission, the AI walkthrough link should arrive per invitation. Complete within 48 hours of receiving it, in one 20-minute sitting with laptop, camera and microphone.

No account, key, hosted URL, or submission has been created automatically. These steps need your credentials and decisions. Do not submit the ZIP itself in place of the links.
