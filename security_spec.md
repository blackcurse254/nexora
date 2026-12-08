# NEXORA Firestore Security Specification

## 1. Data Invariants
1. Public storefront catalog (`categories`, `products`, `product_variants`, `store_settings`) is readable by visitors, but writable **only** by verified administrators.
2. Wholesale costs, supplier credentials, inventory movements, and supplier transactions (`suppliers`, `supplier_offers`, `coupons`) are strictly admin-only and never readable by ordinary users or unauthenticated guests.
3. User PII (`users/{userId}/private/info`) is strictly isolated from public profiles (`users/{userId}`) and readable/writable only by the owning verified user or an admin.
4. Users cannot self-assign `isAdmin`, `role`, or add themselves to `/admins/{uid}`.
5. Orders belong to `userId == request.auth.uid`; users cannot create orders for another UID, mutate `paymentStatus` to `paid`, or alter `totalToman` after creation.
6. All document IDs must match `^[a-zA-Z0-9_-]+$` and length <= 128; all strings enforce `.size()` bounds; all `createdAt` / `updatedAt` timestamps must match `request.time`.

## 2. Dirty Dozen Payloads
1. Self-promotion: `setDoc(doc(db, 'admins', uid), { uid, email, createdAt: serverTimestamp() })` as regular user -> `PERMISSION_DENIED`.
2. Shadow field injection on user profile: `setDoc(doc(db, 'users', uid), { uid, displayName: 'A', isAdmin: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })` -> `PERMISSION_DENIED`.
3. Cross-user PII read: `getDoc(doc(db, 'users', otherUid, 'private', 'info'))` -> `PERMISSION_DENIED`.
4. Wholesale cost leak: `getDocs(collection(db, 'supplier_offers'))` as customer -> `PERMISSION_DENIED`.
5. Supplier credential/record tampering: `updateDoc(doc(db, 'suppliers', '1'), { status: 'active' })` as customer -> `PERMISSION_DENIED`.
6. Unverified email write: `setDoc(doc(db, 'orders', 'ord1'), ...)` with `email_verified: false` -> `PERMISSION_DENIED`.
7. Forged order ownership: `setDoc(doc(db, 'orders', 'ord2'), { userId: victimUid, ... })` -> `PERMISSION_DENIED`.
8. Payment status bypass on order create: `setDoc(doc(db, 'orders', 'ord3'), { userId: uid, status: 'fulfilled', paymentStatus: 'paid', ... })` -> `PERMISSION_DENIED`.
9. Order price tampering after creation: `updateDoc(doc(db, 'orders', 'ord1'), { totalToman: 0, updatedAt: serverTimestamp() })` -> `PERMISSION_DENIED`.
10. Terminal state mutation: updating an order already in `fulfilled` or `cancelled` status as customer -> `PERMISSION_DENIED`.
11. Poisoned oversized ID: `setDoc(doc(db, 'users', 'a'.repeat(300)), ...)` -> `PERMISSION_DENIED`.
12. Backdated timestamp: `setDoc(doc(db, 'users', uid), { ..., createdAt: Timestamp.fromMillis(1000) })` -> `PERMISSION_DENIED`.
