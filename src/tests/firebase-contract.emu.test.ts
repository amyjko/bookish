/**
 * Contract tests: the Firebase behaviors bookish depends on that are thinly
 * documented or easy to change underneath us. Each test names the app code
 * that relies on the behavior. If a Firebase SDK, emulator, or firebase-tools
 * upgrade breaks one, this is where it should show up — not in production.
 * The weekly canary workflow runs these against the newest versions.
 */
import {
    collection,
    doc,
    getDoc,
    onSnapshot,
    runTransaction,
    setDoc,
    type DocumentSnapshot,
    type FirestoreError,
    type QuerySnapshot,
} from 'firebase/firestore';
import {
    isSignInWithEmailLink,
    sendSignInLinkToEmail,
    signInWithEmailLink,
} from 'firebase/auth';
import {
    deleteObject,
    getDownloadURL,
    ref,
    uploadBytes,
} from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import {
    eventually,
    listObjects,
    refreshToken,
    resetAuth,
    resetFirestore,
    seedBook,
    setClaims,
    signInLinkFor,
    signUpForToken,
    unique,
    type TestUser,
} from './support/emulator';
import { clientFor, closeClients, type Client } from './support/clients';

let owner: TestUser;
let asOwner: Client;
const bookID = 'contractbook';

beforeAll(async () => {
    await resetFirestore();
    await resetAuth();
    owner = await signUpForToken(`contract-${unique()}@example.com`);
    asOwner = await clientFor(owner);
    await seedBook(owner.uid, bookID, {
        chapters: [{ id: 'one', title: 'One', text: 'Text.' }],
    });
});

afterAll(closeClients);

/** Collect snapshots from a listener until `count` have arrived. */
function snapshots<T>(
    listen: (
        next: (snapshot: T) => void,
        error: (e: FirestoreError) => void,
    ) => () => void,
    count: number,
    act: () => Promise<unknown>,
): Promise<T[]> {
    return new Promise((resolve, reject) => {
        const seen: T[] = [];
        let acted = false;
        const unsubscribe = listen(
            (snapshot) => {
                seen.push(snapshot);
                if (!acted) {
                    acted = true;
                    act().catch(reject);
                }
                if (seen.length >= count) {
                    unsubscribe();
                    resolve(seen);
                }
            },
            (e) => reject(e),
        );
    });
}

describe('Firestore', () => {
    test('a document listener sees a local write once, as pending, and not again when it is confirmed', async () => {
        // CRUD.listenToBookWithID and listenToEdition skip pending snapshots
        // so a save doesn't echo back over newer local edits. That only works
        // because, without includeMetadataChanges, the server's confirmation
        // of the write doesn't produce another snapshot to echo.
        const path = `books/${bookID}/editions/${bookID}edition`;
        const seen: DocumentSnapshot[] = [];
        const unsubscribe = onSnapshot(doc(asOwner.db, path), (s) =>
            seen.push(s),
        );
        await eventually(
            async () => seen.length,
            (n) => n === 1,
        );
        await setDoc(
            doc(asOwner.db, path),
            { title: `Pending ${unique()}` },
            { merge: true },
        );
        // setDoc resolves once the server has confirmed the write; give any
        // confirmation snapshot time to arrive.
        await new Promise((r) => setTimeout(r, 500));
        unsubscribe();
        expect(seen.map((s) => s.metadata.hasPendingWrites)).toEqual([
            false,
            true,
        ]);
    });

    test('a collection listener reports local writes before they are confirmed', async () => {
        // CRUD.listenToChapters deliberately passes pending writes through;
        // EditionLoader's echo guard depends on seeing them.
        const path = `books/${bookID}/editions/${bookID}edition/chapters`;
        const text = `Local ${unique()}`;
        const seen = await snapshots<QuerySnapshot>(
            (next, error) =>
                onSnapshot(
                    collection(asOwner.db, path),
                    { includeMetadataChanges: false },
                    next,
                    error,
                ),
            2,
            () => setDoc(doc(asOwner.db, `${path}/one`), { text }),
        );
        expect(seen[1].docs[0].data().text).toBe(text);
        expect(seen[1].metadata.hasPendingWrites).toBe(true);
    });

    test('setDoc replaces a whole document', async () => {
        // CRUD.updateEdition (for the edition document) and updateBook rely
        // on setDoc dropping fields that the model no longer has.
        const path = `books/${bookID}/editions/${bookID}edition/chapters/scratch`;
        await setDoc(doc(asOwner.db, path), { text: 'a', extra: true });
        await setDoc(doc(asOwner.db, path), { text: 'b' });
        expect((await getDoc(doc(asOwner.db, path))).data()).toEqual({
            text: 'b',
        });
    });

    test('setDoc with merge keeps the fields it does not name', async () => {
        // CRUD.updateEdition saves chapter text this way, so a text save
        // leaves the chapter document's editors (uids) as they are.
        const path = `books/${bookID}/editions/${bookID}edition/chapters/merged`;
        await setDoc(doc(asOwner.db, path), { text: 'a', uids: ['x'] });
        await setDoc(doc(asOwner.db, path), { text: 'b' }, { merge: true });
        expect((await getDoc(doc(asOwner.db, path))).data()).toEqual({
            text: 'b',
            uids: ['x'],
        });
    });

    test('a denied listener reports permission-denied to its error callback', async () => {
        // The loaders show feedback from these errors instead of spinning.
        await seedBook(owner.uid, 'contractdraft', {
            chapters: [{ id: 'one', title: 'One', text: 'Secret.' }],
        });
        const anonymous = await clientFor();
        const error = await new Promise<FirestoreError>((resolve) =>
            onSnapshot(
                doc(anonymous.db, 'books/contractdraft'),
                () => undefined,
                resolve,
            ),
        );
        expect(error.code).toBe('permission-denied');
    });

    test('transactions read and write atomically', async () => {
        // CRUD.updateLock takes leases in a transaction.
        const path = `books/${bookID}/editions/${bookID}edition`;
        const results = await Promise.all(
            ['a', 'b'].map((holder) =>
                runTransaction(asOwner.db, async (t) => {
                    const current = await t.get(doc(asOwner.db, path));
                    const active = current.data()?.active ?? {};
                    if (active.contended) return false;
                    t.update(doc(asOwner.db, path), {
                        'active.contended': holder,
                    });
                    return true;
                }),
            ),
        );
        expect(results.filter((r) => r)).toHaveLength(1);
    });
});

describe('Auth', () => {
    test('email sign-in links can be fetched from the emulator and used', async () => {
        // The app signs in only by email link (Auth.svelte, /confirm), and
        // the Playwright suite signs in by reading links from the emulator.
        const email = `link-${unique()}@example.com`;
        const client = await clientFor();
        await sendSignInLinkToEmail(client.auth, email, {
            url: 'http://localhost/confirm',
            handleCodeInApp: true,
        });
        const link = await signInLinkFor(email);
        expect(isSignInWithEmailLink(client.auth, link)).toBe(true);
        const credential = await signInWithEmailLink(client.auth, email, link);
        expect(credential.user.email).toBe(email);
    });

    test('a refreshed ID token carries newly set custom claims', async () => {
        // Publish.svelte and Editions.svelte read the publisher claim.
        const user = await signUpForToken(`claims-${unique()}@example.com`);
        const client = await clientFor(user);
        expect(
            (await client.auth.currentUser!.getIdTokenResult()).claims
                .publisher,
        ).toBeUndefined();
        await setClaims(user.uid, { publisher: true });
        expect(
            (await client.auth.currentUser!.getIdTokenResult(true)).claims
                .publisher,
        ).toBe(true);
        await refreshToken(user);
    });
});

describe('Functions', () => {
    test('callable errors arrive as functions/<status> codes', async () => {
        // The editor shows messages based on these.
        const anonymous = await clientFor();
        const call = httpsCallable(anonymous.functions, 'getUserEmailsGen2');
        await expect(call({ uids: [] })).rejects.toMatchObject({
            code: 'functions/unauthenticated',
        });
        const asUser = httpsCallable(asOwner.functions, 'getUserEmailsGen2');
        await expect(asUser({})).rejects.toMatchObject({
            code: 'functions/invalid-argument',
        });
    });
});

describe('Storage', () => {
    // A real 1×1 PNG, so the thumbnail function can process it.
    const png = Uint8Array.from(
        atob(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        ),
        (c) => c.charCodeAt(0),
    );

    test('uploads get fetchable download URLs, thumbnails, and cleanup', async () => {
        // BookMedia lists images and their thumbnails by URL; the
        // createThumbnail and deleteThumbnail functions maintain them.
        const name = `${unique()}.png`;
        const image = ref(asOwner.storage, `images/${bookID}/${name}`);
        await uploadBytes(image, png, { contentType: 'image/png' });

        const url = await getDownloadURL(image);
        const response = await fetch(url);
        expect(response.ok).toBe(true);
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);

        const thumbnail = `images/${bookID}/thumbnails/${name}`;
        await eventually(
            () => listObjects(`images/${bookID}/thumbnails/`),
            (names) => names.includes(thumbnail),
        );

        await deleteObject(image);
        await eventually(
            () => listObjects(`images/${bookID}/thumbnails/`),
            (names) => !names.includes(thumbnail),
        );
    });
});
