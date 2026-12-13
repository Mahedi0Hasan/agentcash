# Agent Banking Hisab (Agent Cash)

Eastern Bank PLC agent banking er daily cash ledger — Bengali UI, voice/text
agent, server PDF. Standalone version: Vite + React client, Vercel
serverless API routes (`api/`), Drizzle ORM over libSQL (Turso).

Charta page: **হিসাব** (Opening/Closing, জমা/উত্তোলন/কমিশন/খরচ, গোনা নগদ),
**Opening – Closing** (Closing = Opening + Agent give cash − Agent took cash),
**Grand Balance মেলানো** (Input Grand Balance lock shoho; Balance = Mother
Balance + Cash Register, Total = Balance − Office commission, Difference =
Input − Total), ar **Cash Register** (Name = Amount line, নোট গণনা).
Protek page e Bangla voice/text agent ache — "জমা দশ হাজার", "এক হাজার
টাকার নোট ত্রিশটা" bollei hisab kore, bhul thakle dhoriye dey. Upor theke
din er puro hisab er PDF download/share kora jay. App ta faka theke shuru
hoy — kono sample data nai, eta asol takar hisab.

## Local run (nijer computer e chalano)

```bash
npm install
npm run dev        # client only (http://localhost:5173)
```

API route shoho chalate hole Vercel CLI diye:

```bash
npm i -g vercel
vercel dev         # client + api/ routes ekshathe
```

Local e database er jonno kichu setup lage na — `TURSO_DATABASE_URL` na
thakle app nijei `local.db` file baniye ney.

## Turso database setup (free, data save rakhar jonno)

Vercel e deploy korle hisab data persist korte Turso (free) database lagbe:

1. https://turso.tech e giye free account khulo (GitHub diye sign in kora jay).
2. Dashboard theke **Create Database** — nam dao, jemon `agent-cash`.
3. Database er page theke **URL** ta copy koro (`libsql://...turso.io`).
4. **Create Token** / Auth Token baniye token ta copy koro.
5. Ei duita Vercel project er Environment Variables e bosao (niche dekho).

Table gulo app nijei prothom use e baniye ney — alada migration chalate
hobe na. (`drizzle/` folder e schema SQL reference hisebe rakha ache.)

## Vercel e import / deploy

1. https://vercel.com/new e jao.
2. **Import Git Repository** theke `Mahedi0Hasan/Agent-cash` select koro.
3. Framework preset **Vite** auto-detect hobe (build command `npm run build`,
   output `dist` — `vercel.json` e deya ache).
4. **Environment Variables** e bosao:
   - `TURSO_DATABASE_URL` — Turso database URL
   - `TURSO_AUTH_TOKEN` — Turso auth token
5. **Deploy** chap dao. Deploy hole Vercel ekta URL dibe — oi link ei app
   cholbe, phone thekeo khola jabe.

> ⚠️ Turso env var na dile app cholbe kintu data save thakbe na (Vercel er
> temporary file e jabe). Deploy er agei env var duita bosiye nio.

## Environment variables

| Name | Required | Kaj |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | Vercel e ha | Turso/libSQL database URL (`libsql://...`) |
| `TURSO_AUTH_TOKEN` | Vercel e ha | Turso auth token |
| `ANTHROPIC_API_KEY` | Na (optional) | Voice agent er LLM parsing (Claude). Na dile built-in Bangla parser cholbe, free. |
| `OPENAI_API_KEY` | Na (optional) | Voice agent er LLM parsing (OpenAI). Ekta key i jothesto. |
| `ANTHROPIC_MODEL` | Na | Default `claude-3-5-haiku-latest` |
| `OPENAI_MODEL` | Na | Default `gpt-4o-mini` |

Voice agent kono API key charai chole — built-in parser Bangla script,
Roman Bangla ar English command bujhe (joma/uttolon/komishon/khoroch,
Mother Balance, Cash Register, lock/unlock, nam = taka line, note gona).
LLM key dile parsing aro smart hobe, kintu proti command e khoroch hobe.

## Project structure

```
src/        React client (App.tsx, api.ts, money.ts, theme.css)
api/        Vercel serverless routes (actions.ts = JSON API, pdf.ts = PDF download)
server/     DB (db.ts, schema.ts), hisab logic, agent, parser, PDF generation
shared/     Types shared by client + server
drizzle/    Schema SQL (reference; tables auto-create on first use)
```

Amounts sob jaygay integer paisa; display te Bangladeshi lakh grouping
(12,34,567). Font: Hind Siliguri.
