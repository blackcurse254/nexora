import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.resolve(__dirname, '../../firebase-applet-config.json');

let firebaseConfig = null;
try {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} catch {
    firebaseConfig = null;
}

function getBaseUrl() {
    if (!firebaseConfig?.projectId || !firebaseConfig?.firestoreDatabaseId) return null;
    return `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
}

export function toFirestoreValue(val) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
        return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    }
    if (val instanceof Date) return { timestampValue: val.toISOString() };
    if (typeof val === 'string') return { stringValue: val };
    if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreValue) } };
    if (typeof val === 'object') {
        const fields = {};
        for (const [k, v] of Object.entries(val)) {
            if (v !== undefined) fields[k] = toFirestoreValue(v);
        }
        return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
}

export function fromFirestoreFields(fields = {}) {
    const out = {};
    for (const [k, v] of Object.entries(fields)) {
        out[k] = fromFirestoreValue(v);
    }
    return out;
}

function fromFirestoreValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('nullValue' in v) return null;
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('timestampValue' in v) return v.timestampValue;
    if ('stringValue' in v) return v.stringValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFirestoreValue);
    if ('mapValue' in v) return fromFirestoreFields(v.mapValue.fields || {});
    return null;
}

export async function firestoreListCollection(collectionName, idToken = null) {
    const base = getBaseUrl();
    if (!base) return [];
    const headers = {};
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    const res = await fetch(`${base}/${encodeURIComponent(collectionName)}?pageSize=200`, { headers });
    if (!res.ok) {
        throw new Error(`Firestore list ${collectionName} failed (${res.status})`);
    }
    const data = await res.json();
    return (data.documents || []).map((doc) => {
        const id = doc.name.split('/').pop();
        return { id, ...fromFirestoreFields(doc.fields || {}) };
    });
}

export async function firestoreUpsertDocument(collectionName, docId, payload, idToken) {
    const base = getBaseUrl();
    if (!base || !idToken) return false;
    const fields = {};
    for (const [k, v] of Object.entries(payload)) {
        if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    const res = await fetch(
        `${base}/${encodeURIComponent(collectionName)}/${encodeURIComponent(String(docId))}`,
        {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ fields }),
        },
    );
    return res.ok;
}

export function getFirebaseClientConfig() {
    return firebaseConfig;
}
