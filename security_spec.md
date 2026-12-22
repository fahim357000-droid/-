# Security Spec — 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 Cloud Vault

## 1. Data Invariants
1. Only a verified admin — either a bootstrapped owner email (`fahim357000@gmail.com` or `akramulhassanfahimm@gmail.com` with `email_verified == true`), the claimed `ownerUid` in `/adminConfig/owner`, or a verified email listed in `/adminConfig/owner.adminEmails` (max 10 emails) — can create, update, delete, or list private records (`trustedDevices`, `subscribers`, `paymentRequests`) or write public config (`appConfig/settings`, `channelConfig/order`).
2. `/adminConfig/owner` supports a one-time atomic claim (`create`) by any verified Google user only when the document does not yet exist, forcing `ownerUid == request.auth.uid`, `ownerEmail == request.auth.token.email.lower()`, `ownerEmail in adminEmails`, and `createdAt == request.time`. Subsequent updates are strictly admin-only and preserve `createdAt`.
3. `appConfig/settings` and `channelConfig/order` permit public `get` only (no `list`) so visitors see live branding, theme, and Channel #1 without signing in.
4. All PII collections (`trustedDevices`, `subscribers`, `paymentRequests`) are strictly admin-only (`get`, `list`, `create`, `update`, `delete`).
5. Every document ID matches `^[a-zA-Z0-9_\-]+$` with length <= 128.
6. Every write enforces strict allowed/required key lists (`hasAll` + `hasOnly`), exact field types, string size limits, array size bounds (`order.size() <= 500`, `adminEmails.size() <= 10`), and server timestamps (`updatedAt == request.time`).

## 2. Adversarial Test Matrix (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Write to `appConfig/settings`**: `{ brandName: "Hacked" }` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: token `{ email: "fahim357000@gmail.com", email_verified: false }` writing `trustedDevices/dev1` -> `PERMISSION_DENIED`.
3. **Second Claim Overwrite on `/adminConfig/owner`**: non-admin user trying to `create` or `update` `/adminConfig/owner` once claimed -> `PERMISSION_DENIED`.
4. **Cross-UID Claim Spoof on `/adminConfig/owner`**: user `uidA` trying to create `/adminConfig/owner` with `ownerUid: "uidB"` -> `PERMISSION_DENIED`.
5. **Unbounded `adminEmails` Array**: `adminEmails` with 11 items -> `PERMISSION_DENIED`.
6. **Non-Admin User Reading `subscribers/sub1`** (PII leak) -> `PERMISSION_DENIED`.
7. **Non-Admin User Listing `trustedDevices`** (MAC scraping) -> `PERMISSION_DENIED`.
8. **Non-Admin User Listing `paymentRequests`** -> `PERMISSION_DENIED`.
9. **Shadow Field Injection on `appConfig/settings`**: extra key `isAdmin: true` -> `PERMISSION_DENIED`.
10. **Invalid Theme Enum on `appConfig/settings`**: `themePreset: "neon-xss"` -> `PERMISSION_DENIED`.
11. **Malformed MAC Address on `trustedDevices/d1`**: `mac: "not-a-mac"` -> `PERMISSION_DENIED`.
12. **Forged Client Timestamp / Oversized ID / Blanket `list` on `adminConfig`, `appConfig`, or `channelConfig`** -> `PERMISSION_DENIED`.
