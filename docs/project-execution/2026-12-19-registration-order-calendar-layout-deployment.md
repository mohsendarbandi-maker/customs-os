# Registration order Jalali calendar layout deployment

- Change: PR #387, merged as `5b2c1743cd4617ec379e769fe4381fb138c61613`.
- Scope: isolate the shared Jalali date picker calendar layout with RTL seven-column weekday/day grids and fixed day-cell dimensions.
- Validation before merge: Customs OS Build passed; verify-chat-modern-final passed; read-only runtime dependency inventory passed.
- Data/API impact: none. No database migration or production data mutation is required.
- Deployment: production workflow is triggered by this `[deploy-approved]` commit after merge.
