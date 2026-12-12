# QuoteFlow — Architecture

## Application
Expo + React Native + TypeScript + Expo Router.

Responsibilities:
- UI and navigation
- Form validation for user experience
- Supabase authentication
- Reading RLS-protected data
- Calling approved database RPCs
- Generating and sharing PDFs on-device

## Backend
Supabase provides:
- Authentication
- PostgreSQL database
- Row Level Security
- Database functions (RPC)
- Edge Functions
- Optional storage when genuinely required

No separate backend server is planned for V1.

## Data entities
- profiles
- clients
- documents
- document_items
- payments
- document_sequences

All user-owned records must have clear ownership relationships.

## Database access
- Reads use RLS-protected tables or views.
- Critical writes use transactional RPC functions.
- Document item ownership must be validated through its parent document.
- Privileged helper functions belong in a private schema.
- SECURITY DEFINER functions must use a restricted search_path, schema-qualified references and explicit permissions.
- Expose only necessary RPC entry points through an API-accessible schema.

## Document lifecycle
Draft -> Finalized -> Cancelled/Void

- Drafts can be edited.
- Finalized invoices are immutable.
- Issued invoice numbers are never reused.
- Corrections must preserve the original financial record.
- Formal credit-note support is a later milestone.

## Invoice numbering
- Separate quotation and invoice sequences.
- Financial-year-aware numbering.
- Allocate invoice numbers during finalization.
- Use database row locking to prevent concurrent duplicate numbers.

## GST
Keep business registration status separate from supply tax treatment.
Tax calculations and document eligibility must be validated on the server.
Mixed supplies and special GST cases require CA-reviewed rules.

## Edge Functions
Planned:
- ai-assist: text suggestions only.
- send-reminder: optional future functionality.

AI functions must authenticate users, validate inputs, enforce quotas and protect provider secrets.

## PDF
Use a shared document rendering system with distinct layouts for:
- Tax Invoice
- Bill of Supply
- Non-GST document
- Quotation

Generate PDFs on-device using Expo Print and share using Expo Sharing.
Do not store PDFs in PostgreSQL.

## Security principles
- RLS on every user-owned table.
- No service-role keys in the mobile application.
- No AI secrets in EXPO_PUBLIC variables.
- Server-side validation and financial calculations.
- Append-only payment history.
- Explicit authorization for every privileged operation.
