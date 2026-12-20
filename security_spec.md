# Shopping Hisab — Firestore Security Specification

## 1. Data Invariants
1. Every document lives strictly under `/users/{userId}` and requires `request.auth.uid == userId` and `ownerId == request.auth.uid`.
2. Writes require a verified email token (`request.auth.token.email_verified == true`).
3. Every document ID path variable is validated with `isValidId()` on single-document operations (`get`, `create`, `update`, `delete`).
4. `list` rules enforce `resource.data.ownerId == request.auth.uid` on the resource itself and never rely on client filtering.
5. All `createdAt` fields equal `request.time` on creation and are immutable on update; `updatedAt` equals `request.time` on update.
6. All strings and arrays have explicit `.size()` bounds; all prices and quantities are bounded non-negative numbers.
7. Once a `ShoppingSession` reaches `status == 'completed'`, it is permanently locked against further updates.
8. `ActualPurchase`, `PriceHistoryEntry`, and `AuditEvent` records are immutable after creation (price history and purchases can only be modified on uncompleted sessions or deleted if the user deletes their data).
9. No shadow fields are permitted: `create` enforces `hasAll` + `hasOnly`, and `update` uses action-based `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Attack Payloads
1. Cross-user read: User B requests `get /users/userA/lists/l1` -> `PERMISSION_DENIED`.
2. Cross-user list: User B queries `/users/userA/items` -> `PERMISSION_DENIED`.
3. Owner spoofing: User A creates `/users/userA/items/i1` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. Unverified email write: Token with `email_verified: false` creates `/users/userA/lists/l1` -> `PERMISSION_DENIED`.
5. Shadow field injection: Create `ShoppingItem` with extra `isAdmin: true` field -> `PERMISSION_DENIED`.
6. Malformed ID poisoning: Create list with ID containing spaces or > 128 chars -> `PERMISSION_DENIED`.
7. Negative price tampering: Update `ShoppingItem` with `actualTotal: -500` -> `PERMISSION_DENIED`.
8. Completed trip mutation: Update `ShoppingSession` where existing `status == 'completed'` -> `PERMISSION_DENIED`.
9. Client timestamp forgery: Create `ShoppingList` with `createdAt: "2020-01-01T00:00:00Z"` instead of server timestamp -> `PERMISSION_DENIED`.
10. Unbounded array DoS: Create `Bill` with 500 `lineItems` -> `PERMISSION_DENIED`.
11. Immutable field mutation: Update `ShoppingList` changing `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
12. Value poisoning on update: Update `ShoppingList.name` to a boolean or 10KB string -> `PERMISSION_DENIED`.
