# QuoteFlow — Development Status

## Current milestone: Foundation

### Completed
- [x] Node.js 26.15.0 configured through NVM.
- [x] Expo SDK 58 project initialized.
- [x] Expo Router and TypeScript installed.

### In progress
- [ ] Resolve TypeScript CSS import errors.
- [ ] Validate Expo project with Expo Doctor.
- [ ] Establish design tokens and theme system.
- [ ] Complete project documentation.
- [ ] Create initial Git baseline.

## Upcoming milestones

1. Foundation and design system.
2. Authentication and business onboarding.
3. Client management.
4. Quotations.
5. GST-aware invoices and finalization.
6. PDF generation and sharing.
7. Payment tracking and dashboard.
8. Security testing and deployment.
9. AI writing assistance.
10. Play Store preparation.

## Known issues
- TypeScript currently reports CSS import errors in:
  - src/components/animated-icon.web.tsx
  - src/constants/theme.ts

These must be resolved and verified before the foundation milestone is marked complete.

## Important decisions
- Online-only V1.
- No payment gateway initially.
- No offline synchronization initially.
- AI comes after the core document workflow.
- CA review required before public release.
