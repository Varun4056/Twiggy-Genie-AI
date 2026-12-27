# AI usage log

Retrospective of the documented project development and testing. Dates describe actual observed development events, not reconstructed Git commit dates.

| Tool | Contribution | Verification / human involvement |
|---|---|---|
| ChatGPT, 21–22 Dec 2026 | Initial project scaffolding, Node/SQLite commerce and authenticated MCP tools, UI, documentation, evaluation and automated testing; troubleshooting local Windows setup and Gemini model errors. | Varun extracted and ran the project locally, set private configuration and tested simulated ordering. |
| Cursor, 22 Dec 2026 | AI-assisted edits to the interface, provider handling and review/search behavior. | Varun applied and tested the updates on his machine. Exact individual Cursor prompts/edits are not retained in this log. |
| ChatGPT, 22 Dec 2026 | Integrated Groq as a configurable hosted provider, Gemini backup, deterministic local fallback, provider-deadline/retry logic, and duplicate-cart-mutation handling; added mocked provider integration tests and guided a retry regression fix. | Varun configured and rotated API keys privately, replaced changed files, fixed the retry limit, ran tests (19/19 reported passing), ran the 40-intent evaluation (34/40; no measured constraint violations), and tested actual Groq ordering and tracking. |
| ChatGPT, 22 Dec 2026 | Guided GitHub staging and secret checks, Render Docker deployment and live demo testing. | Varun created the repository, committed/pushed code, configured Render environment variables and deployed the application. Live Groq search and order preview were observed. |
| ChatGPT, 27 Dec 2026 | Reviewed the uploaded current agent and commerce code, architecture, README and recorded evaluation. Updated documentation to reflect the real mixed-provider evaluation, live links, configuration, known limitations and AI assistance. | Latest uploaded agent and commerce code passed the 16 tests available in the reconstructed local test workspace. The separate 19-test Windows run was observed previously, not recreated here. Runtime code was not modified by this documentation update. |

## Known limitations

- The recorded evaluation is 34/40, not 40/40. It includes mixed Groq/local modes. The reported provider cost is unknown, not zero.
- Free hosting may sleep or lose local SQLite state on restart.
- The project is a simulation; no real deliveries or payments. Catalogue allergy labels are not medical guarantees.
- The evaluator and tool names have not been changed to inflate results. No claim is made about hidden-test scores.
- Development involved substantial AI assistance. The contestant must review the actual code, verify the competition rules and make only truthful submission declarations. This log does not certify independent authorship or understanding of every line.
