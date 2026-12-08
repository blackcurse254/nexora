/**
 * Dirty Dozen Security Rule Verification Spec for NEXORA Firestore Rules.
 * Executed against @firebase/rules-unit-testing when emulator is available.
 */
export const dirtyDozenCases = [
    { name: '1. Self-promotion to /admins/{uid}', collection: 'admins', op: 'create', expected: 'PERMISSION_DENIED' },
    { name: '2. Shadow field injection (isAdmin: true) on /users/{uid}', collection: 'users', op: 'create', expected: 'PERMISSION_DENIED' },
    { name: '3. Cross-user PII read on /users/{other}/private/info', collection: 'users/private', op: 'get', expected: 'PERMISSION_DENIED' },
    { name: '4. Wholesale cost leak on /supplier_offers', collection: 'supplier_offers', op: 'list', expected: 'PERMISSION_DENIED' },
    { name: '5. Supplier record tampering as customer', collection: 'suppliers', op: 'update', expected: 'PERMISSION_DENIED' },
    { name: '6. Unverified email order creation', collection: 'orders', op: 'create', expected: 'PERMISSION_DENIED' },
    { name: '7. Forged order ownership (userId != auth.uid)', collection: 'orders', op: 'create', expected: 'PERMISSION_DENIED' },
    { name: '8. Payment status bypass on create (status: fulfilled)', collection: 'orders', op: 'create', expected: 'PERMISSION_DENIED' },
    { name: '9. Order price tampering after creation (totalToman: 0)', collection: 'orders', op: 'update', expected: 'PERMISSION_DENIED' },
    { name: '10. Terminal order mutation (fulfilled -> cancelled)', collection: 'orders', op: 'update', expected: 'PERMISSION_DENIED' },
    { name: '11. Oversized document ID (>128 chars)', collection: 'users', op: 'create', expected: 'PERMISSION_DENIED' },
    { name: '12. Backdated createdAt timestamp (!= request.time)', collection: 'users', op: 'create', expected: 'PERMISSION_DENIED' },
];
