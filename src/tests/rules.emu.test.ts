/**
 * The Firestore and Storage security rules, tested through the Firebase
 * client SDK the app uses, as each kind of person who can reach the data:
 * anonymous readers, signed-in strangers, a book's owner, an edition
 * editor, a chapter editor, and a publisher. Rules are the only thing
 * standing between the public internet and every book's drafts and
 * permissions, so each deny path matters as much as each allow.
 */
import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    query,
    setDoc,
    updateDoc,
    where,
} from 'firebase/firestore';
import { ref, uploadBytes, getBytes } from 'firebase/storage';
import {
    editionPathFor,
    readDoc,
    refreshToken,
    resetAuth,
    resetFirestore,
    seedBook,
    setClaims,
    signUpForToken,
    unique,
    type TestUser,
} from './support/emulator';
import {
    allowed,
    clientFor,
    closeClients,
    denied,
    type Client,
} from './support/clients';

let owner: TestUser, editor: TestUser, chapterEditor: TestUser;
let stranger: TestUser, publisher: TestUser;
let asOwner: Client, asEditor: Client, asChapterEditor: Client;
let asStranger: Client, asAnonymous: Client, asPublisher: Client;

// A draft book: the owner, an edition editor, and a chapter editor who may
// edit only chapter "one". And a published book by the same owner.
const draft = 'draftbook';
const published = 'pubbook';
const draftEdition = editionPathFor(draft);
const publishedEdition = editionPathFor(published);

beforeAll(async () => {
    await resetFirestore();
    await resetAuth();
    const id = unique();
    owner = await signUpForToken(`owner-${id}@example.com`);
    editor = await signUpForToken(`editor-${id}@example.com`);
    chapterEditor = await signUpForToken(`chapter-${id}@example.com`);
    stranger = await signUpForToken(`stranger-${id}@example.com`);
    publisher = await signUpForToken(`publisher-${id}@example.com`);
    await setClaims(publisher.uid, { publisher: true });
    publisher = await refreshToken(publisher);

    asOwner = await clientFor(owner);
    asEditor = await clientFor(editor);
    asChapterEditor = await clientFor(chapterEditor);
    asStranger = await clientFor(stranger);
    asAnonymous = await clientFor();
    asPublisher = await clientFor(publisher);
});

beforeEach(async () => {
    await seedBook(owner.uid, draft, {
        title: 'Draft',
        editionEditors: [editor.uid],
        chapters: [
            {
                id: 'one',
                title: 'One',
                text: 'Secret draft text.',
                uids: [owner.uid, chapterEditor.uid],
            },
            { id: 'two', title: 'Two', text: 'More.', uids: [owner.uid] },
        ],
    });
    await seedBook(owner.uid, published, {
        title: 'Published',
        published: 1700000000000,
        domain: 'published-book',
        chapters: [{ id: 'one', title: 'One', text: 'Public text.' }],
    });
});

afterAll(closeClients);

const book = (c: Client, id: string) => doc(c.db, 'books', id);
const edition = (c: Client, path: string) => doc(c.db, path);
const chapter = (c: Client, path: string, id: string) =>
    doc(c.db, `${path}/chapters/${id}`);

describe('reading', () => {
    test('anyone can read a published book, edition, and chapter', async () => {
        for (const c of [asAnonymous, asStranger]) {
            expect((await allowed(getDoc(book(c, published)))).exists()).toBe(
                true,
            );
            await allowed(getDoc(edition(c, publishedEdition)));
            expect(
                (
                    await allowed(getDoc(chapter(c, publishedEdition, 'one')))
                ).data()?.text,
            ).toBe('Public text.');
            await allowed(
                getDocs(collection(c.db, `${publishedEdition}/chapters`)),
            );
        }
    });

    test('strangers cannot read a draft book, edition, or chapter', async () => {
        for (const c of [asAnonymous, asStranger]) {
            await denied(getDoc(book(c, draft)));
            await denied(getDoc(edition(c, draftEdition)));
            await denied(getDoc(chapter(c, draftEdition, 'one')));
            await denied(getDocs(collection(c.db, `${draftEdition}/chapters`)));
        }
    });

    test('every collaborator can read a draft', async () => {
        for (const c of [asOwner, asEditor, asChapterEditor]) {
            await allowed(getDoc(book(c, draft)));
            await allowed(getDoc(edition(c, draftEdition)));
            await allowed(getDoc(chapter(c, draftEdition, 'one')));
            await allowed(
                getDocs(collection(c.db, `${draftEdition}/chapters`)),
            );
        }
    });

    test('a missing book reads as missing, not as forbidden', async () => {
        const missing = await allowed(getDoc(book(asStranger, 'nosuchbook')));
        expect(missing.exists()).toBe(false);
    });

    test('the queries the app makes are allowed', async () => {
        // The /read listing.
        const listed = await allowed(
            getDocs(
                query(
                    collection(asAnonymous.db, 'books'),
                    where('published', '==', true),
                ),
            ),
        );
        expect(listed.docs.map((d) => d.id)).toEqual([published]);
        // The /write listings.
        const owned = await allowed(
            getDocs(
                query(
                    collection(asOwner.db, 'books'),
                    where('uids', 'array-contains', owner.uid),
                ),
            ),
        );
        expect(owned.size).toBe(2);
        const partial = await allowed(
            getDocs(
                query(
                    collection(asChapterEditor.db, 'books'),
                    where('readuids', 'array-contains', chapterEditor.uid),
                ),
            ),
        );
        expect(partial.docs.map((d) => d.id)).toEqual([draft]);
        // Resolving a published book's subdomain.
        const byDomain = await allowed(
            getDocs(
                query(
                    collection(asAnonymous.db, 'books'),
                    where('domain', '==', 'published-book'),
                    where('published', '==', true),
                ),
            ),
        );
        expect(byDomain.size).toBe(1);
    });

    test('nobody can list every book', async () => {
        await denied(getDocs(collection(asStranger.db, 'books')));
    });
});

describe('creating books', () => {
    const fresh = (uid: string, overrides: Record<string, unknown> = {}) => ({
        title: 'Untitled',
        authors: [],
        description: '',
        cover: null,
        published: false,
        domain: null,
        editions: [],
        uids: [uid],
        readuids: [],
        ...overrides,
    });

    test('signed-in people can create a book they own', async () => {
        await allowed(
            addDoc(collection(asStranger.db, 'books'), fresh(stranger.uid)),
        );
        await denied(
            addDoc(collection(asAnonymous.db, 'books'), fresh('nobody')),
        );
    });

    test('a new book cannot be owned by, or shared with, someone else', async () => {
        await denied(
            addDoc(collection(asStranger.db, 'books'), fresh(owner.uid)),
        );
        await denied(
            addDoc(
                collection(asStranger.db, 'books'),
                fresh(stranger.uid, { readuids: [owner.uid] }),
            ),
        );
    });

    test('only publishers can create an already published book', async () => {
        await denied(
            addDoc(
                collection(asStranger.db, 'books'),
                fresh(stranger.uid, { published: true }),
            ),
        );
        await allowed(
            addDoc(
                collection(asPublisher.db, 'books'),
                fresh(publisher.uid, { published: true }),
            ),
        );
    });
});

describe('updating books', () => {
    test('the owner can change anything but publication', async () => {
        await allowed(
            updateDoc(book(asOwner, draft), {
                title: 'Renamed',
                domain: 'renamed',
                uids: [owner.uid, editor.uid],
            }),
        );
        await denied(updateDoc(book(asOwner, draft), { published: true }));
    });

    test('a publisher who owns a book can publish it', async () => {
        await setClaims(owner.uid, { publisher: true });
        const asOwningPublisher = await clientFor(await refreshToken(owner));
        await allowed(
            updateDoc(book(asOwningPublisher, draft), { published: true }),
        );
        await setClaims(owner.uid, {});
    });

    test('edition editors can update the book’s edition summary', async () => {
        // Saving an edition mirrors its title, authors, and editions info
        // onto the book.
        await allowed(
            updateDoc(book(asEditor, draft), {
                title: 'Edited by editor',
                authors: ['Someone'],
            }),
        );
    });

    test('collaborators cannot take over a book', async () => {
        for (const c of [asEditor, asChapterEditor]) {
            await denied(
                updateDoc(book(c, draft), {
                    uids: [owner.uid, c.auth.currentUser!.uid],
                }),
            );
            await denied(updateDoc(book(c, draft), { domain: 'hijacked' }));
        }
        expect((await readDoc(`books/${draft}`))?.uids).toEqual([owner.uid]);
    });

    test('strangers cannot update or delete a book', async () => {
        await denied(updateDoc(book(asStranger, draft), { title: 'Mine' }));
        await denied(updateDoc(book(asStranger, published), { title: 'Mine' }));
        await denied(deleteDoc(book(asStranger, draft)));
        await denied(deleteDoc(book(asEditor, draft)));
        await allowed(deleteDoc(book(asOwner, draft)));
    });
});

describe('editions', () => {
    const blankEdition = (bookID: string, overrides = {}) => ({
        bookRef: doc(asOwner.db, 'books', bookID),
        title: 'Second',
        number: 2,
        published: null,
        uids: [],
        chapteruids: [],
        chapters: [],
        ...overrides,
    });

    test('only book owners can create an edition', async () => {
        await allowed(
            addDoc(
                collection(asOwner.db, `books/${draft}/editions`),
                blankEdition(draft),
            ),
        );
        for (const c of [asEditor, asChapterEditor, asStranger])
            await denied(
                addDoc(
                    collection(c.db, `books/${draft}/editions`),
                    blankEdition(draft),
                ),
            );
    });

    test('a new edition cannot be published without the claim', async () => {
        await denied(
            addDoc(
                collection(asOwner.db, `books/${draft}/editions`),
                blankEdition(draft, { published: Date.now() }),
            ),
        );
    });

    test('edition editors can edit an edition', async () => {
        await allowed(
            updateDoc(edition(asEditor, draftEdition), { title: 'New title' }),
        );
        await allowed(
            updateDoc(edition(asOwner, draftEdition), { title: 'Again' }),
        );
    });

    test('chapter editors can save chapter metadata and leases', async () => {
        const current = await readDoc(draftEdition);
        await allowed(
            updateDoc(edition(asChapterEditor, draftEdition), {
                chapters: current?.chapters,
                active: { one: chapterEditor.uid },
            }),
        );
    });

    test('chapter editors cannot grant themselves the edition', async () => {
        await denied(
            updateDoc(edition(asChapterEditor, draftEdition), {
                uids: [owner.uid, chapterEditor.uid],
            }),
        );
        await denied(
            updateDoc(edition(asChapterEditor, draftEdition), {
                chapteruids: [chapterEditor.uid, stranger.uid],
            }),
        );
    });

    test('only publishers can change whether an edition is published', async () => {
        await denied(
            updateDoc(edition(asOwner, draftEdition), {
                published: Date.now(),
            }),
        );
        await denied(
            updateDoc(edition(asStranger, draftEdition), { title: 'x' }),
        );
    });

    test('only book owners can delete an edition', async () => {
        await denied(deleteDoc(edition(asEditor, draftEdition)));
        await denied(deleteDoc(edition(asStranger, draftEdition)));
        await allowed(deleteDoc(edition(asOwner, draftEdition)));
    });
});

describe('chapters', () => {
    test('chapter editors can edit the text of their chapter', async () => {
        // The app saves text by merging, which leaves the editors alone.
        await allowed(
            setDoc(
                chapter(asChapterEditor, draftEdition, 'one'),
                { text: 'Revised.' },
                { merge: true },
            ),
        );
    });

    // #372: rules used to let any chapter editor edit any chapter.
    test('chapter editors cannot edit chapters they are not editors of', async () => {
        await denied(
            setDoc(
                chapter(asChapterEditor, draftEdition, 'two'),
                { text: 'Hijacked.' },
                { merge: true },
            ),
        );
    });

    test('chapter editors cannot change who edits their chapter', async () => {
        await denied(
            updateDoc(chapter(asChapterEditor, draftEdition, 'one'), {
                uids: [owner.uid, chapterEditor.uid, stranger.uid],
            }),
        );
        // Nor drop the editors by replacing the whole document.
        await denied(
            setDoc(chapter(asChapterEditor, draftEdition, 'one'), {
                text: 'Revised.',
            }),
        );
    });

    test('naming yourself in the edition’s chapter list grants no chapter', async () => {
        // Rules can't stop a chapter editor rewriting the edition's chapters
        // list, but the editors listed there don't guard the text.
        const current = await readDoc(draftEdition);
        const chapters = (current?.chapters as { uids: string[] }[]).map(
            (c) => ({ ...c, uids: [...c.uids, chapterEditor.uid] }),
        );
        await allowed(
            updateDoc(edition(asChapterEditor, draftEdition), { chapters }),
        );
        await denied(
            setDoc(
                chapter(asChapterEditor, draftEdition, 'two'),
                { text: 'Hijacked.' },
                { merge: true },
            ),
        );
    });

    test('edition editors can edit any chapter and change its editors', async () => {
        await allowed(
            setDoc(
                chapter(asEditor, draftEdition, 'two'),
                { text: 'Edited.' },
                { merge: true },
            ),
        );
        await allowed(
            updateDoc(chapter(asEditor, draftEdition, 'two'), {
                uids: [owner.uid, chapterEditor.uid],
            }),
        );
        await allowed(
            setDoc(
                chapter(asChapterEditor, draftEdition, 'two'),
                { text: 'Now mine.' },
                { merge: true },
            ),
        );
    });

    test('strangers cannot edit, create, or delete chapters', async () => {
        await denied(
            setDoc(chapter(asStranger, draftEdition, 'one'), { text: 'x' }),
        );
        await denied(
            setDoc(chapter(asStranger, publishedEdition, 'one'), {
                text: 'x',
            }),
        );
        await denied(
            addDoc(collection(asStranger.db, `${draftEdition}/chapters`), {
                text: 'x',
            }),
        );
        await denied(deleteDoc(chapter(asStranger, draftEdition, 'one')));
    });

    test('only edition editors can create and delete chapters', async () => {
        await denied(
            addDoc(collection(asChapterEditor.db, `${draftEdition}/chapters`), {
                text: '',
            }),
        );
        await denied(deleteDoc(chapter(asChapterEditor, draftEdition, 'two')));
        await allowed(
            addDoc(collection(asEditor.db, `${draftEdition}/chapters`), {
                text: '',
            }),
        );
        await allowed(deleteDoc(chapter(asEditor, draftEdition, 'two')));
    });
});

describe('images', () => {
    // A real 1×1 PNG, so the thumbnail function can process it.
    const png = Uint8Array.from(
        atob(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        ),
        (c) => c.charCodeAt(0),
    );
    const image = (c: Client, bookID: string, name: string) =>
        ref(c.storage, `images/${bookID}/${name}`);

    test('collaborators can upload a book’s images', async () => {
        for (const c of [asOwner, asEditor, asChapterEditor])
            await allowed(
                uploadBytes(image(c, draft, `${unique()}.png`), png, {
                    contentType: 'image/png',
                }),
            );
    });

    test('strangers cannot upload or replace a book’s images', async () => {
        const name = `${unique()}.png`;
        await allowed(
            uploadBytes(image(asOwner, draft, name), png, {
                contentType: 'image/png',
            }),
        );
        for (const c of [asStranger, asAnonymous])
            await denied(
                uploadBytes(image(c, draft, name), png, {
                    contentType: 'image/png',
                }),
            );
    });

    test('uploads must be images of reasonable size', async () => {
        await denied(
            uploadBytes(
                image(asOwner, draft, `${unique()}.html`),
                new TextEncoder().encode('<script>alert(1)</script>'),
                { contentType: 'text/html' },
            ),
        );
        await denied(
            uploadBytes(
                image(asOwner, draft, `${unique()}.png`),
                new Uint8Array(21 * 1024 * 1024),
                { contentType: 'image/png' },
            ),
        );
    });

    test('anyone can read images', async () => {
        const name = `${unique()}.png`;
        await allowed(
            uploadBytes(image(asOwner, published, name), png, {
                contentType: 'image/png',
            }),
        );
        await allowed(getBytes(image(asAnonymous, published, name)));
    });
});
