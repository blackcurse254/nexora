import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf8');

test('Firestore Rules: zero hardcoded email addresses remain', () => {
    assert.equal(/@gmail\.com/i.test(rulesText), false, 'Hardcoded personal gmail address must never appear in rules');
    assert.equal(/shayan\.usefi6/i.test(rulesText), false, 'Hardcoded admin identifier must never appear in rules');
});

test('Firestore Rules: isAdmin() relies exclusively on trusted custom claims or /admins/{uid}', () => {
    assert.match(rulesText, /request\.auth\.token\.admin\s*==\s*true/);
    assert.match(rulesText, /request\.auth\.token\.role\s*==\s*'admin'/);
    assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/admins\/\$\(request\.auth\.uid\)\)/);
});

test('Firestore Rules: enforces Dirty Dozen security invariants across collections', () => {
    // 1. Direct /admins self-promotion blocked
    assert.match(rulesText, /match \/admins\/\{uid\}[\s\S]*?allow create, update, delete:\s*if false;/);

    // 2. User shadow field / admin escalation blocked via strict keys().hasOnly allowlist on /users/{userId}
    assert.match(rulesText, /function isValidUserProfile[\s\S]*?data\.keys\(\)\.hasOnly\(\['uid', 'displayName', 'preferredLocale', 'createdAt', 'updatedAt'\]\)/);
    assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(\['displayName', 'preferredLocale', 'updatedAt'\]\)/);

    // 3. Cross-user PII subcollection strictly owner-or-admin
    assert.match(rulesText, /match \/private\/\{docId\}[\s\S]*?allow get:\s*if \(isOwner\(userId\) \|\| isAdmin\(\)\)/);

    // 4-5. Wholesale supplier offers, suppliers, coupons locked behind isAdmin()
    assert.match(rulesText, /match \/suppliers\/\{supplierId\}[\s\S]*?allow list:\s*if isAdmin\(\);/);
    assert.match(rulesText, /match \/supplier_offers\/\{offerId\}[\s\S]*?allow list:\s*if isAdmin\(\);/);
    assert.match(rulesText, /match \/coupons\/\{couponId\}[\s\S]*?allow list:\s*if isAdmin\(\);/);

    // 6-10. Orders enforce emailVerified, userId ownership, pending_payment/unpaid initial state, immutable price/total, and non-terminal transition
    assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
    assert.match(rulesText, /incoming\(\)\.userId == request\.auth\.uid/);
    assert.match(rulesText, /incoming\(\)\.status == 'pending_payment'/);
    assert.match(rulesText, /incoming\(\)\.paymentStatus == 'unpaid'/);
    assert.match(rulesText, /incoming\(\)\.subtotalToman == existing\(\)\.subtotalToman/);
    assert.match(rulesText, /incoming\(\)\.totalToman == existing\(\)\.totalToman/);
    assert.match(rulesText, /existing\(\)\.status == 'pending_payment'/);

    // 11-12. Document ID length/regex guard and server request.time enforcement
    assert.match(rulesText, /function isValidId\(id\)[\s\S]*?id\.size\(\) <= 128/);
    assert.match(rulesText, /createdAt == request\.time/);
    assert.match(rulesText, /updatedAt == request\.time/);
});

test('Firestore Rules Emulator suite (skipped automatically when FIRESTORE_EMULATOR_HOST / JVM unavailable)', async (t) => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
        t.skip('FIRESTORE_EMULATOR_HOST not running (no Java JVM in runtime); static rules + eslint security checks executed.');
        return;
    }
    const { initializeTestEnvironment, assertFails } = await import('@firebase/rules-unit-testing');
    const env = await initializeTestEnvironment({
        projectId: 'nexora-rules-test',
        firestore: { rules: rulesText },
    });
    try {
        const aliceDb = env.authenticatedContext('alice', { email: 'alice@example.com', email_verified: true }).firestore();
        await assertFails(aliceDb.collection('admins').doc('alice').set({ uid: 'alice' }));
        await assertFails(aliceDb.collection('supplier_offers').doc('offer1').get());
    } finally {
        await env.cleanup();
    }
});
