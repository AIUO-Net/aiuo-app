# Project Rules — AIUO App

## Mandatory i18n Policy (Always Enforced)

Every user-facing string in this repository **MUST** go through the global i18n system. Never hardcode Chinese or English UI text anywhere outside the i18n catalogs.

1. **All UI copy must live in `src/i18n/zh.ts` and `src/i18n/en.ts`**:
   - Screen titles, labels, notes, placeholders, buttons, toasts, confirmation dialogs, error messages, share titles, accessibility labels, and provider preset display names MUST be retrieved via `t(...)` from `@/i18n`.
   - Always add matching keys and identical `{placeholder}` parameters to **both** `src/i18n/zh.ts` and `src/i18n/en.ts` in the same change.
2. **No hardcoded locale punctuation or formatting**:
   - Use `joinLabel(...)` and `joinList(...)` from `@/i18n` instead of hardcoding `"，"` or `"、"`.
   - Format dates/times using `currentLocale()` (see `src/lib/time.ts`) so language switches take effect immediately without restarting the app.
3. **Native permission & OS strings must be localized**:
   - Any new iOS `Info.plist` usage description or localized OS copy must be added to both `assets/locales/en.json` and `assets/locales/zh-Hans.json` (and Android `values/` + `values-zh-rCN/` for native Android modules).
4. **Verification**:
   - Run `pnpm typecheck` and `pnpm test` after every change. `test/i18n.test.ts` guards key/placeholder parity and fails if hardcoded Chinese copy or Chinese separators appear in `src/` outside `src/i18n/`.
