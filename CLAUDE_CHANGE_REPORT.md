# QuoteFlow change report (2026-12-29)

## Defects fixed
| Severity | Problem and cause | Behaviour now | Files |
|---|---|---|---|
| Critical | New users hit a dead end: API returns 403 `ACCOUNT_NOT_FOUND`, client only treated 404 as "no profile" | New users reach onboarding | `src/features/auth/auth-service.ts` |
| High | Conversion always failed for composition/unregistered suppliers (wrong document type and tax) | Composition: bill of supply, exempt 0%. Unregistered: non-GST invoice 0%. Regular: unchanged | `invoices/invoice-storage.ts`, `conversion-regression-test.ts` |
| High | Conversion dropped the quotation-level discount, overbilling the client | Discount folded into line discounts | same |
| High | Retrying a create after a timeout made a new idempotency key, so duplicates were possible | Same key and body reused after network/5xx errors | `auth/retry-safe-create.ts` (new), client/quotation/invoice storage, test |
| Medium | Server did not check document type against GST registration on finalise | Rejected server-side. Skipped if no business profile exists | `backend/app/routers/invoices.py`, `test_invoices.py` |
| Medium | Deleting a numbered (cancelled) invoice left no trace | Audit entry with record snapshot | same |
| Medium | Finalise failure after quotation save looked like the save failed | "Saved but not finalised" message; wording says "marked as sent" | `quotation-storage.ts`, `quotation-form.tsx`, `documents.tsx`, tests |
| Medium | Editing a document whose client was deleted lost the client snapshot; conversion had the same gap | Stored snapshot preserved | `documents.tsx` |
| Medium | Update/delete/finalise/cancel did not send the version the user was viewing | `expectedVersion` passed, so stale actions are refused | `documents.tsx`, `invoice-storage.ts`, `business-profile-workflows.ts` |
| Low | Line breaks collapsed in PDF notes/terms | Preserved | `documents/pdf-builder.ts`, `pdf-export-test.ts` |
| Build | 3 TypeScript errors, 2 failing tests expecting a non-existent `finalized` quotation status | Pass; tests expect `sent` | `documents.tsx`, `finalization-confirmation-test.ts` |
| Build | `npm ci` failed (lockfile out of sync); `node-forge` high advisory | Lockfile repaired and patched; `package.json` unchanged | `package-lock.json` |

## Requested UI changes
- Corner glows removed: `components/ui/ambient-background.tsx` **deleted**, usages removed from home, clients, documents, settings, privacy, bootstrap, sign-in and email-confirmation screens; related keyframes removed from `global.css`.
- Business card is static: `business-card.tsx`, `business-profile-screen.tsx`, `global.css`.
- Quotations/Invoices underline: sliding behaviour kept as in the original (owner decision, 2026-12-29). No auto-sliding existed.
- Money count-up: none existed.
- Navbar sliding indicator: unchanged.

## Docs
`CHANGELOG.md`, `DEVELOPMENT_STATUS.md` (correction note), `ARCHITECTURE.md` (invoice line).

## Behaviour to know about
- Converted invoices can differ from the quotation by a paisa per line, because the overall discount is applied per line.
