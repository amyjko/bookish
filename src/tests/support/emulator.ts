/**
 * Helpers that arrange and inspect state in the dedicated test emulators
 * over their REST APIs, as an all-powerful "owner" that bypasses security
 * rules. Shared by the Playwright emulator suite (e2e-emulator/) and the
 * vitest emulator project (src/**\/*.emu.test.ts). Nothing here depends on
 * a browser or on the Firebase client SDK, so these keep working however the
 * SDK changes.
 */
import { BUCKET, EMULATOR_PORTS, PROJECT } from './ports';

export { PROJECT, BUCKET, EMULATOR_PORTS };

export const AUTH = `http://127.0.0.1:${EMULATOR_PORTS.auth}`;
export const FIRESTORE = `http://127.0.0.1:${EMULATOR_PORTS.firestore}`;
export const STORAGE = `http://127.0.0.1:${EMULATOR_PORTS.storage}`;
export const FUNCTIONS = `http://127.0.0.1:${EMULATOR_PORTS.functions}/${PROJECT}/us-central1`;

const owner = {
    Authorization: 'Bearer owner',
    'Content-Type': 'application/json',
};

/** A suffix so repeated runs against one emulator never collide. */
export const unique = () => Math.random().toString(36).slice(2, 8);

async function ok(res: Response, what: string) {
    if (!res.ok) throw new Error(`${what}: ${res.status} ${await res.text()}`);
    return res;
}

// ——— Lifecycle ———

/** Whether all the emulators a suite needs are answering. */
export async function emulatorsRunning(): Promise<boolean> {
    try {
        await Promise.all([
            fetch(FIRESTORE),
            fetch(AUTH),
            fetch(STORAGE),
            fetch(`http://127.0.0.1:${EMULATOR_PORTS.functions}`),
        ]);
        return true;
    } catch {
        return false;
    }
}

/** Delete every Firestore document in the test project. */
export async function resetFirestore() {
    await ok(
        await fetch(
            `${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
            { method: 'DELETE' },
        ),
        'resetFirestore',
    );
}

/** Delete every account in the test project. */
export async function resetAuth() {
    await ok(
        await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, {
            method: 'DELETE',
        }),
        'resetAuth',
    );
}

/** Delete every stored object under a prefix in the test bucket. */
export async function resetStorage(prefix = '') {
    for (const name of await listObjects(prefix))
        await fetch(`${STORAGE}/v0/b/${BUCKET}/o/${encodeURIComponent(name)}`, {
            method: 'DELETE',
            headers: owner,
        });
}

// ——— Auth ———

const IDENTITY = `${AUTH}/identitytoolkit.googleapis.com/v1`;
const PASSWORD = 'probe-password-1';

async function accounts(): Promise<{ email: string; localId: string }[]> {
    const res = await fetch(`${IDENTITY}/projects/${PROJECT}/accounts:query`, {
        method: 'POST',
        headers: owner,
        body: JSON.stringify({}),
    });
    const body = (await res.json()) as {
        userInfo?: { email: string; localId: string }[];
    };
    return body.userInfo ?? [];
}

/** Look up an account's uid in the auth emulator. */
export async function uidFor(email: string): Promise<string> {
    const uid = (await accounts()).find((u) => u.email === email)?.localId;
    if (!uid) throw new Error(`No account for ${email} in the auth emulator`);
    return uid;
}

/** Whether an account with this email exists. */
export async function accountExists(email: string): Promise<boolean> {
    return (await accounts()).some((u) => u.email === email);
}

/** Create an account directly in the auth emulator (for arranging tests). */
export async function createAccount(email: string) {
    await ok(
        await fetch(`${IDENTITY}/accounts:signUp?key=fake-api-key`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password: PASSWORD }),
        }),
        `createAccount ${email}`,
    );
}

export type TestUser = { email: string; uid: string; token: string };

/** Create an account and sign in as it, returning its uid and an ID token. */
export async function signUpForToken(email: string): Promise<TestUser> {
    const res = await ok(
        await fetch(`${IDENTITY}/accounts:signUp?key=fake-api-key`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password: PASSWORD }),
        }),
        `signUp ${email}`,
    );
    const body = (await res.json()) as { localId: string; idToken: string };
    return { email, uid: body.localId, token: body.idToken };
}

/** Sign in again, e.g. to get a token that carries newly set claims. */
export async function refreshToken(user: TestUser): Promise<TestUser> {
    const res = await ok(
        await fetch(
            `${IDENTITY}/accounts:signInWithPassword?key=fake-api-key`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: user.email,
                    password: PASSWORD,
                    returnSecureToken: true,
                }),
            },
        ),
        `signIn ${user.email}`,
    );
    const body = (await res.json()) as { idToken: string };
    return { ...user, token: body.idToken };
}

/** The password every test account is created with. */
export const TEST_PASSWORD = PASSWORD;

/** Set custom claims (e.g. { publisher: true }) on an account. */
export async function setClaims(uid: string, claims: Record<string, unknown>) {
    await ok(
        await fetch(`${IDENTITY}/projects/${PROJECT}/accounts:update`, {
            method: 'POST',
            headers: owner,
            body: JSON.stringify({
                localId: uid,
                customAttributes: JSON.stringify(claims),
            }),
        }),
        'setClaims',
    );
}

/** The most recent email sign-in link the emulator sent to this address. */
export async function signInLinkFor(email: string): Promise<string> {
    const oob = (await (
        await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)
    ).json()) as { oobCodes: { email: string; oobLink: string }[] };
    const link = oob.oobCodes
        .filter((code) => code.email === email)
        .at(-1)?.oobLink;
    if (!link) throw new Error(`No sign-in link for ${email} in the emulator`);
    return link;
}

// ——— Firestore REST ———

const DB = `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents`;
const REFBASE = `projects/${PROJECT}/databases/(default)/documents`;

export type Value = Record<string, unknown>;
export const S = (s: string): Value => ({ stringValue: s });
export const B = (b: boolean): Value => ({ booleanValue: b });
export const I = (n: number): Value => ({ integerValue: String(n) });
export const NULL: Value = { nullValue: null };
export const ARR = (...values: Value[]): Value => ({ arrayValue: { values } });
export const MAP = (fields: Record<string, Value>): Value => ({
    mapValue: { fields },
});
export const REF = (path: string): Value => ({
    referenceValue: `${REFBASE}/${path}`,
});
const OR_NULL = <T>(value: T | null, f: (v: T) => Value) =>
    value === null ? NULL : f(value);

/** Write a whole document, bypassing rules. */
export async function putDoc(path: string, fields: Record<string, Value>) {
    await ok(
        await fetch(`${DB}/${path}`, {
            method: 'PATCH',
            headers: owner,
            body: JSON.stringify({ fields }),
        }),
        `Seeding ${path}`,
    );
}

/** Overwrite only the given fields of a document, bypassing rules. */
export async function patchDoc(path: string, fields: Record<string, Value>) {
    const mask = Object.keys(fields)
        .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
        .join('&');
    await ok(
        await fetch(`${DB}/${path}?${mask}`, {
            method: 'PATCH',
            headers: owner,
            body: JSON.stringify({ fields }),
        }),
        `Patching ${path}`,
    );
}

/** Decode a Firestore REST value into plain JSON. */
function decode(value: Value): unknown {
    if ('stringValue' in value) return value.stringValue;
    if ('booleanValue' in value) return value.booleanValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('doubleValue' in value) return value.doubleValue;
    if ('nullValue' in value) return null;
    if ('referenceValue' in value)
        return (value.referenceValue as string).slice(REFBASE.length + 1);
    if ('arrayValue' in value)
        return (
            ((value.arrayValue as { values?: Value[] }).values ?? []) as Value[]
        ).map(decode);
    if ('mapValue' in value)
        return Object.fromEntries(
            Object.entries(
                (value.mapValue as { fields?: Record<string, Value> }).fields ??
                    {},
            ).map(([k, v]) => [k, decode(v)]),
        );
    return value;
}

/** Read a document as plain JSON, bypassing rules; undefined if missing. */
export async function readDoc(
    path: string,
): Promise<Record<string, unknown> | undefined> {
    const res = await fetch(`${DB}/${path}`, { headers: owner });
    if (res.status === 404) return undefined;
    await ok(res, `Reading ${path}`);
    const body = (await res.json()) as { fields?: Record<string, Value> };
    return decode({ mapValue: { fields: body.fields ?? {} } }) as Record<
        string,
        unknown
    >;
}

/** List a collection's document IDs, bypassing rules. */
export async function listDocIDs(path: string): Promise<string[]> {
    const res = await ok(
        await fetch(`${DB}/${path}?pageSize=300`, { headers: owner }),
        `Listing ${path}`,
    );
    const body = (await res.json()) as { documents?: { name: string }[] };
    return (body.documents ?? []).map((d) => d.name.split('/').at(-1)!);
}

export type SeedChapter = {
    id: string;
    title: string;
    text: string;
    forthcoming?: boolean;
    /** Who may edit this chapter; defaults to the book's owner. */
    uids?: string[];
};

export type SeedOptions = {
    title?: string;
    authors?: string[];
    chapters: SeedChapter[];
    references?: Record<string, string | string[]>;
    glossary?: Record<
        string,
        { phrase: string; definition: string; synonyms: string[] }
    >;
    symbols?: Record<string, string>;
    /** The edition's publication time, or null (the default) for a draft. */
    published?: number | null;
    /** The book's subdomain. */
    domain?: string | null;
    /** Edition-level editors, besides the owner. */
    editionEditors?: string[];
};

/** The path of the single edition seedBook creates. */
export const editionPathFor = (bookID: string) =>
    `books/${bookID}/editions/${bookID}edition`;

/**
 * Seed a book the given user owns, with one edition and the given chapters,
 * references, and glossary, in the same shape the app writes. Ids are
 * caller-chosen so each test can use its own book without cross-test
 * coupling.
 */
export async function seedBook(
    uid: string,
    bookID: string,
    options: SeedOptions,
) {
    const title = options.title ?? 'Probe Book';
    const authors = options.authors ?? ['Probe Author'];
    const editionPath = editionPathFor(bookID);
    const published = options.published ?? null;
    const editionUIDs = [uid, ...(options.editionEditors ?? [])];
    const chapterUIDs = Array.from(
        new Set(options.chapters.flatMap((c) => c.uids ?? [uid])),
    );

    for (const chapter of options.chapters)
        await putDoc(`${editionPath}/chapters/${chapter.id}`, {
            text: S(chapter.text),
            // Each chapter document carries its editors, for the rules.
            uids: ARR(...(chapter.uids ?? [uid]).map(S)),
        });

    await putDoc(editionPath, {
        bookRef: REF(`books/${bookID}`),
        title: S(title),
        number: I(1),
        summary: S(''),
        published: OR_NULL(published, I),
        authors: ARR(...authors.map(S)),
        images: MAP({}),
        description: S(''),
        chapters: ARR(
            ...options.chapters.map((chapter) =>
                MAP({
                    ref: REF(`${editionPath}/chapters/${chapter.id}`),
                    id: S(chapter.id),
                    title: S(chapter.title),
                    authors: ARR(),
                    image: NULL,
                    numbered: B(true),
                    forthcoming: B(chapter.forthcoming ?? false),
                    uids: ARR(...(chapter.uids ?? [uid]).map(S)),
                }),
            ),
        ),
        license: S('All rights reserved.'),
        acknowledgements: S(''),
        tags: ARR(),
        sources: MAP({}),
        references: MAP(
            Object.fromEntries(
                Object.entries(options.references ?? {}).map(([id, text]) => [
                    id,
                    typeof text === 'string' ? S(text) : ARR(...text.map(S)),
                ]),
            ),
        ),
        symbols: MAP(
            Object.fromEntries(
                Object.entries(options.symbols ?? {}).map(([k, v]) => [
                    k,
                    S(v),
                ]),
            ),
        ),
        glossary: MAP(
            Object.fromEntries(
                Object.entries(options.glossary ?? {}).map(([id, entry]) => [
                    id,
                    MAP({
                        phrase: S(entry.phrase),
                        definition: S(entry.definition),
                        synonyms: ARR(...entry.synonyms.map(S)),
                    }),
                ]),
            ),
        ),
        theme: NULL,
        base: NULL,
        uids: ARR(...editionUIDs.map(S)),
        chapteruids: ARR(...chapterUIDs.map(S)),
        active: MAP({}),
        gtagid: NULL,
    });

    const readuids = Array.from(new Set([...editionUIDs, ...chapterUIDs]));
    await putDoc(`books/${bookID}`, {
        title: S(title),
        authors: ARR(...authors.map(S)),
        description: S(''),
        cover: NULL,
        published: B(published !== null),
        editions: ARR(
            MAP({
                ref: REF(editionPath),
                summary: S(''),
                number: I(1),
                published: OR_NULL(published, I),
                editionuids: ARR(...editionUIDs.map(S)),
                chapteruids: ARR(...chapterUIDs.map(S)),
            }),
        ),
        domain: OR_NULL(options.domain ?? null, S),
        uids: ARR(S(uid)),
        readuids: ARR(...readuids.map(S)),
    });
}

/** Set who can edit (uids) and partially edit (readuids) a seeded book. */
export async function setBookAccess(
    bookID: string,
    uids: string[],
    readuids: string[],
) {
    await patchDoc(`books/${bookID}`, {
        uids: ARR(...uids.map(S)),
        readuids: ARR(...readuids.map(S)),
    });
}

// ——— Storage ———

/** Names of stored objects under a prefix in the test bucket. */
export async function listObjects(prefix: string): Promise<string[]> {
    const res = await fetch(
        `${STORAGE}/v0/b/${BUCKET}/o?prefix=${encodeURIComponent(prefix)}`,
        { headers: owner },
    );
    if (!res.ok) return [];
    const body = (await res.json()) as { items?: { name: string }[] };
    return (body.items ?? []).map((item) => item.name);
}

// ——— Callable functions ———

/** Call a callable function over HTTP, optionally as a signed-in user. */
export async function callFunction(
    name: string,
    data: unknown,
    token?: string,
): Promise<{ status: number; result?: unknown; error?: { status: string } }> {
    const res = await fetch(`${FUNCTIONS}/${name}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ data }),
    });
    return { status: res.status, ...(await res.json()) };
}

/** Poll until a condition holds, for effects that land asynchronously
 *  (storage triggers, listener echoes) — instead of fixed sleeps. */
export async function eventually<T>(
    probe: () => Promise<T>,
    accept: (value: T) => boolean,
    timeout = 15000,
): Promise<T> {
    const start = Date.now();
    let last: T = await probe();
    while (!accept(last)) {
        if (Date.now() - start > timeout)
            throw new Error(
                `Condition not met within ${timeout}ms; last value: ${JSON.stringify(last)}`,
            );
        await new Promise((r) => setTimeout(r, 100));
        last = await probe();
    }
    return last;
}
