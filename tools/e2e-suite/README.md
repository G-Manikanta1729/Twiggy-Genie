# Twiggy Genie — Production E2E, API & MCP Verification Suite

Isolated Playwright + TypeScript test suite targeting deployed or local Twiggy Genie environments without modifying application source code, database schema, datasets, or MCP tool definitions.

## Environment Variable Names

- `FRONTEND_URL` — Target frontend origin (defaults to `https://twiggy-genie-pied-nine.vercel.app`)
- `BACKEND_URL` — Target backend origin (defaults to `https://twiggy-genie-backend-bill.onrender.com`)
- `RUN_PROD_WRITE` — Must be `"true"` to run write E2E and MCP tests (`write-e2e`, `mcp`)
- `CHROME_PATH` — Optional path to local Chrome executable
- `E2E_TEST_EMAIL` / `E2E_TEST_PASSWORD` — Optional dedicated test account overrides

## Commands

```powershell
cd tools/e2e-suite
npm install
npm run typecheck

# 1. Safe read-only tests (Frontend Desktop, Mobile, API Read-Only)
npm run test:readonly

# 2. MCP Streamable HTTP tests (creates isolated eval user, revokes token on exit)
npm run test:mcp

# 3. Full Write E2E + MCP suite (isolated eval accounts, revokes tokens on exit)
npm run test:write

# 4. Run everything and open the HTML report
npm run test:all
npm run report
```
