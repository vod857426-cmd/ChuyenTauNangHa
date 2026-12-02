# Security Specification — Atelier Prompt Vault

## 1. Data Invariants
1. Every document across `/users/{userId}` and its subcollections (`appearance`, `items`, `drafts`, `backups`) belongs strictly to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. Subcollection documents (`appearance`, `items`, `drafts`, `backups`) cannot be created or modified unless the parent `/users/{userId}` vault profile exists (`Master Gate`).
3. No user can list `/users` or read another user's `/users/{otherUserId}` profile (PII isolation for `email` and vault password hash).
4. All `list` queries on subcollections explicitly verify `resource.data.uid == request.auth.uid` without `get()`/`exists()` inside `allow list`.
5. All writes validate exact required and allowed key sets (`hasAll` + `hasOnly`), field types, string/array bounds, regex patterns (`passwordHash`, `passwordSalt`, hex colors, `https://` URLs), immutable fields (`uid`, `createdAt`), and server timestamps (`request.time`).
6. No unverified accounts (`email_verified != true`) can read or write any document.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Read `/users/u1/items/i1` with `auth == null`.
2. **Unverified Email Spoof**: Write `/users/u1` with `auth.uid == 'u1'` and `auth.token.email_verified == false`.
3. **Cross-Tenant PII Read**: Authenticated user `u2` calls `get` on `/users/u1`.
4. **Cross-Tenant Item Hijack**: Authenticated user `u2` calls `create` on `/users/u1/items/i1` with `uid: 'u2'`.
5. **Identity Spoofing on Create**: Authenticated user `u1` creates `/users/u1/items/i1` with `uid: 'u2'`.
6. **Shadow Field Injection**: User `u1` updates `/users/u1` adding ghost field `isAdmin: true`.
7. **Immutable Timestamp Tampering**: User `u1` updates `/users/u1/items/i1` changing `createdAt` or providing a forged client `updatedAt != request.time`.
8. **Resource Poisoning via Oversized ID**: User `u1` creates `/users/u1/items/<200-char-invalid-id>` or invalid chars (`../bad`).
9. **XSS / Unsafe URL Scheme**: User `u1` creates `/users/u1/items/i2` with `url: "javascript:alert(1)"`.
10. **Array Exhaustion**: User `u1` creates `/users/u1/items/i3` with 15 tags (`tags.size() > 10`) or non-string first element (`tags: [123]`).
11. **Value Poisoning on Appearance**: User `u1` writes `/users/u1/appearance/current` with `bgColor: "red; background:url(javascript:1)"` or `bgBlur: 999`.
12. **Orphaned Subcollection Write**: User `u3` (who has no `/users/u3` parent document yet) attempts to create `/users/u3/items/i1`.
