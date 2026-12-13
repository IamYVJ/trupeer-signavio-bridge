# Process Bridge: Trupeer × SAP Signavio (prototype)

A working prototype that connects Trupeer to SAP Signavio Process Manager, in both directions.

**Live demo:** https://iamyvj.github.io/trupeer-signavio-bridge/ (no login needed; Signavio is simulated in your browser)

| Customer need | What the prototype does |
|---|---|
| Turn existing processes into process maps | **Tab 1:** pulls any BPMN model from Signavio as BPMN 2.0 XML and reads it into Trupeer's own simple process model (steps, decisions, lanes, events). Tick several models to analyse them together |
| Generate BPMN inside Trupeer | **Tab 2:** turns SOP steps into valid BPMN 2.0, with automatic layout (Signavio refuses BPMN without diagram coordinates). Free-form transcripts are first turned into steps by an AI call (optional, needs `ANTHROPIC_API_KEY` in `.env`; the key stays in the local helper server) |
| Run variance analysis | **Tab 3:** compares real-life variants with the designed process: missing, extra and out-of-order steps, conformance score, case-weighted step coverage |
| Identify processes to standardise | **Tabs 3–4:** core / optional / local steps, merge candidates, a proposed standard process, and what each variant would have to change |
| Push results back into Signavio | **Tab 4:** imports the standard process into Signavio; also exports a variance report and an event log CSV (the Process Intelligence input format) |

Sample data is fictional: a Procure-to-Pay process as designed, plus four regional variants.

## Run it

```powershell
npm install
npm run dev        # http://localhost:5173  (demo mode: Signavio is simulated in the browser)
npm test           # core logic tests
```

### Against a real Signavio tenant

```powershell
copy .env.example .env     # fill in SIGNAVIO_USER and SIGNAVIO_PASSWORD (never committed)
npm run probe              # checks login, lists models, exports one
npm run server             # local helper on 127.0.0.1:8787, keeps the login off the browser
npm run dev                # the header now says "Connected to Signavio"
```

The browser never sees the credentials. The helper server holds them, listens on `127.0.0.1` only, refuses requests
from other websites (Origin / Host check), and exposes only six routes: four for Signavio (`status`, `models`,
`models/:id/bpmn`, `import`) and two for the optional transcript step (`ai/status`, `ai/sop`).

## How it works

```
Signavio ──BPMN 2.0 XML──▶ fromBpmn ─▶ Trupeer model ─▶ analyse ─▶ standardise ─▶ toBpmn ──▶ Signavio
                                             ▲
              SOP text ──────── sopToModel ──┘
```

- `src/core/bpmn.ts`: BPMN ⇄ model. `layout.ts`: layered auto-layout (loops routed underneath).
- `src/core/variance.ts`: step matching by name similarity, longest-common-subsequence comparison, conditional (rework / skip) steps kept out of the "order" check.
- `src/core/standardise.ts`: core ≥ 60% of cases, optional ≥ 25% (both adjustable), the rest is local and dropped for review.
- `src/signavio/client.ts`: one interface, two implementations: `MockSignavio` (browser) and `LiveSignavio` (via `server/`).

## Signavio API calls used (verified against a live trial tenant, EU region)

| Purpose | Call |
|---|---|
| Login | `POST /p/login` (form: `name`, `password`, `tokenonly=true`) → token, sent as `x-signavio-id` + `JSESSIONID` cookie |
| List | `GET /p/directory` and `GET /p/directory/{id}` (walks the folder tree; only models of type "Business Process Diagram (BPMN 2.0)" are listed, value chains and DMN have no BPMN export) |
| Export | `GET /p/model/{id}/bpmn2_0_xml` |
| Import | `POST /p/bpmn2_0-import`, multipart: file field **`bpmn2_0file`**, `directory=/directory/{id}` → `mainModelId` |

## Limits (honest list)

- The AI transcript step only runs with the local helper server and your own API key. The public demo shows a pre-generated example instead, and says so on screen. The AI writes SOP lines; the BPMN itself is always built by deterministic code, so a transcript can never produce invalid XML.
- Variants are given as models (from SOPs or Signavio). Mining variants directly from raw event logs is the next step: Process Intelligence's Ingestion API takes CSV, and `eventLogCsv()` already produces that shape.
- Step matching is word-overlap based, and the app shows what it treated as the same step. A production version would use an LLM or embeddings with human confirmation.
- The standard process is sequential with "needed?" decisions. It does not infer parallel work.
- Single-user login from `.env`. Production needs OAuth/SSO and per-tenant configuration.
- Import goes to the workspace root; a dedicated "Trupeer" folder and revision handling (update instead of create) are next.
