# Data Plan

## Context provenance
- `ata tmr space add koro` (verbatim build request; add the user's existing Agent Banking Hisab app as a space here)
- Uploaded spec files are the source of truth: `~/workspace/user/files/DATA-PLAN.md` (complete feature/formula history), `~/workspace/user/files/space.json` (name + full feature description), `~/workspace/user/files/package.json` (original deps: pdf-lib, @pdf-lib/fontkit, drizzle-orm, recharts, zod, react-query). The original app's code and saved data were not uploaded; the user was told it starts empty, so this recreation starts with no seeded rows.
- Key spec facts carried over verbatim: Bengali-script UI keeping English terms Opening Balance / Closing Balance / Grand Balance / Cash Register; four page tabs (হিসাব ledger, Opening – Closing, Grand Balance মেলানো, Cash Register with নোট গণনা); date picker applies to every page and selecting a date loads that day's saved হিসাব (no আগের দিনগুলো page); formulas Closing = Opening + Agent give cash − Agent took cash; Balance = Mother Balance + Cash Register; Total Balance = Balance − Office commission; Difference Grand Balance = Input Grand Balance − Total Balance (মিলেছে at zero); CASH = Input Cash Register − sum of named Name = Amount lines; note counts (1000/500/200/100/50/20/10/5/2/1) matched against CASH; Grand Balance Next button saves and carries Cash Register into Cash Register page's Input Cash Register keeping named lines; Input Grand Balance lock enforced server-side; only নোট গণনা is collapsible (ছোট করো/খুলো, body hidden not unmounted, choice remembered on device); Bengali voice/text AI agent on every page (bn-BD speech recognition + synthesis, typed fallback, server-side parsing via ctx.inference, deterministic mistake checks: non-zero difference, negative CASH/Closing, notes not matching CASH, counted cash mismatch, missing fields; reply spoken and shown, conversation carries across tabs, session-only); server-generated PDF of the selected day (pdf-lib + @pdf-lib/fontkit, embedded subsetted Noto Sans Bengali + Noto Sans) stored in blobs, in-app PdfViewer preview, share button with text/copy fallbacks, base64 returned for chat delivery; amounts integer paisa, Bangladeshi lakh grouping; Hind Siliguri font; quiet neutral design, one accent, Closing Balance figure carries the colour.

## Tested sources
### Uploaded spec files
**Used by**: whole build (pages, formulas, labels, behaviour)
**Test command**: `read ~/workspace/user/files/DATA-PLAN.md, space.json, package.json`
**Sample output**: full feature history incl. formulas above; deps pdf-lib ^1.17.1, @pdf-lib/fontkit ^1.1.1
**Processing**: recreate faithfully; no sample/seed rows (real money ledger)

### ctx.inference (voice-agent command parsing)
**Used by**: agentCommand action
**Test command**: `printf 'return await ctx.inference.complete("Parse Bengali command: জমা দশ হাজার. Return ops.", { schema: ... })' | bun /opt/muse/assets/spaces/ts-runtime/dist/probe-ctx.js`
**Sample output**: `{"ops":[{"kind":"deposit","amountTaka":10000}]}`
**Processing**: structured ops schema; amounts validated server-side; reply + mistake checks built deterministically from stored totals; Bengali number words for spoken reply

### System Bengali fonts for server PDF
**Used by**: generateDayPdf (embedded subset fonts in server/src/pdfFonts.ts)
**Test command**: `fc-list | grep -i bengali; ls /usr/share/fonts/truetype/noto/NotoSansBengali-*.ttf; python3 -c 'import fontTools'`
**Sample output**: NotoSansBengali-Regular.ttf (201964 B), NotoSansBengali-Bold.ttf (210996 B), NotoSans-Regular/Bold present; fonttools ok
**Processing**: subset with fontTools (Bengali + Latin + digits + ৳) to base64 TS module; pdf-lib + fontkit embed at runtime

### Hind Siliguri web font
**Used by**: client theme.css @import
**Test command**: per spec (only runtime fetch, system-font fallback)
**Sample output**: n/a
**Processing**: Google Fonts CSS; fallback system Bengali fonts

## Long-term data behavior
- **Refresh policy**: none; data changes only when the user enters it (no schedules)
- **Growth**: one day-sheet per date (ledger day + transactions, opening-closing form, grand balance, cash register + lines + note counts); past days reached by selecting their date
- **Ordering**: transactions chronological within a day with running balance
- **Time semantics**: day keyed by user's local calendar date YYYY-MM-DD; amounts integer paisa, displayed in taka with lakh grouping

## Rejected approaches
- **Tried**: seeding sample transactions
  **Why rejected**: real money ledger; must start empty (spec)
- **Tried**: client-side PDF download/share only
  **Why rejected**: phone webview blocks blob downloads and file sharing (spec history); server PDF + in-app preview + base64 chat delivery instead

## Unslop design pass (2026-12-13)
- User asked `/unslop use koro`. Applied the unslop skill by Damir Sokolovsky (@heydamir), CC BY 4.0, https://github.com/heydamir/unslop (README + SKILL.md + references/signs.md + references/tokens.md read from the repo). Design-only: features, content, page order, formulas, labels and saved data unchanged.
- Direction: paper ledger book and ink at an agent-banking counter; character exact, calm, a little warm; moment = the Closing Balance / CASH figure carrying the one green accent; signature = the ledger double rule under final totals (Closing, Difference, নোট মোট).
- Audit found light slop: accent green spread over chrome (filled PDF/save/mic/send, outlined share/add/next, tinted agent panel, green positive amounts), pill radius everywhere, 700-weight figures and semibold headings, mixed icon sizes/strokes, ⚠/✓ glyphs, no hover/focus states. Fixed: ink primary + hairline secondary + quiet button system in theme.css, neutral ramp with hairline borders (light + dark), weights 400–600, lucide 16/18 stroke 1.5, control radius 8–10, focus-visible ring, reduced-motion guard; listening mic keeps its pulse (live state).
