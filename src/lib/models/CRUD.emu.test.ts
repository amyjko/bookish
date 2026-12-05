/**
 * CRUD.ts against the Firestore emulator, through the app's own Firebase
 * singletons: what each write actually leaves in the database. Every other
 * test mocks CRUD, so these are the only tests of the code that persists
 * people's books.
 */
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './Firebase';
import {
    createBook,
    createNewEdition,
    isSubdomainAvailable,
    listenToBooksByName,
    updateEdition,
    updateLock,
} from './CRUD';
import Book, { type BookSpecification } from './book/Book';
import Edition, { type EditionSpecification } from './book/Edition';
import {
    editionPathFor,
    listDocIDs,
    patchDoc,
    readDoc,
    resetAuth,
    resetFirestore,
    seedBook,
    setBookAccess,
    signUpForToken,
    S,
    ARR,
    TEST_PASSWORD,
    unique,
    type TestUser,
} from '../../tests/support/emulator';

let owner: TestUser;
let editor: TestUser;

beforeAll(async () => {
    await resetFirestore();
    await resetAuth();
    owner = await signUpForToken(`crud-owner-${unique()}@example.com`);
    editor = await signUpForToken(`crud-editor-${unique()}@example.com`);
});

async function signInAs(user: TestUser) {
    if (!auth) throw new Error('No Firebase auth');
    await signOut(auth);
    await signInWithEmailAndPassword(auth, user.email, TEST_PASSWORD);
}

/** Load a book and its first edition the way the app's listeners do. */
async function load(bookID: string): Promise<{ book: Book; edition: Edition }> {
    if (!db) throw new Error('No Firestore');
    const bookDoc = await getDoc(doc(db, 'books', bookID));
    const book = Book.fromJSON(bookID, bookDoc.data() as BookSpecification);
    const editionID = book.getEditions()[0].ref.id;
    const editionDoc = await getDoc(
        doc(db, `books/${bookID}/editions/${editionID}`),
    );
    let edition = Edition.fromJSON(
        editionDoc.ref,
        editionDoc.data() as EditionSpecification,
    );
    // Chapter text lives in chapter documents; load it as EditionLoader does.
    const chapters = await Promise.all(
        edition.chapters.map(async (c) =>
            c.ref ? ((await getDoc(c.ref)).data()?.text ?? '') : '',
        ),
    );
    edition = edition.withChapters(
        edition.chapters.map((c, i) => c.withText(chapters[i])),
    );
    return { book, edition };
}

describe('createBook', () => {
    test('creates a book owned by its creator, with one edition and chapter', async () => {
        await signInAs(owner);
        const bookID = await createBook(owner.uid);

        const book = await readDoc(`books/${bookID}`);
        expect(book).toMatchObject({
            title: 'Untitled',
            published: false,
            uids: [owner.uid],
        });
        const editions = book?.editions as { ref: string }[];
        expect(editions).toHaveLength(1);

        const edition = await readDoc(editions[0].ref);
        expect(edition).toMatchObject({ number: 1, published: null });
        const chapters = edition?.chapters as { ref: string }[];
        expect(chapters).toHaveLength(1);
        // The chapter's text document exists and its ref was persisted.
        expect(await readDoc(chapters[0].ref)).toEqual({ text: '', uids: [] });
    });
});

describe('updateEdition', () => {
    let bookID: string;
    beforeEach(async () => {
        bookID = `crud${unique()}`;
        await seedBook(owner.uid, bookID, {
            chapters: [
                { id: 'one', title: 'One', text: 'First.' },
                { id: 'two', title: 'Two', text: 'Second.' },
            ],
        });
        await signInAs(owner);
    });

    test('writes only changed chapter text', async () => {
        const { book, edition } = await load(bookID);
        const one = edition.getChapter('one')!;
        const revised = edition.withRevisedChapter(
            one,
            one.withText('First, revised.'),
        );
        await updateEdition(book, edition, revised);
        const path = `${editionPathFor(bookID)}/chapters`;
        expect(await readDoc(`${path}/one`)).toEqual({
            text: 'First, revised.',
            uids: [owner.uid],
        });
        expect(await readDoc(`${path}/two`)).toEqual({
            text: 'Second.',
            uids: [owner.uid],
        });
    });

    test('copies a chapter’s editors to its document, for the rules', async () => {
        const { book, edition } = await load(bookID);
        const two = edition.getChapter('two')!;
        const revised = edition.withRevisedChapter(
            two,
            two.withEditors([owner.uid, 'someone']),
        );
        await updateEdition(book, edition, revised);
        expect(await readDoc(`${editionPathFor(bookID)}/chapters/two`)).toEqual(
            { text: 'Second.', uids: [owner.uid, 'someone'] },
        );
    });

    // #372: the rules refuse chapter editors' writes to other chapters, so a
    // save with nothing to compare against must not rewrite those.
    test('a chapter editor’s first save writes only their chapter', async () => {
        const shared = `crud${unique()}`;
        await seedBook(owner.uid, shared, {
            chapters: [
                {
                    id: 'mine',
                    title: 'Mine',
                    text: 'Mine.',
                    uids: [owner.uid, editor.uid],
                },
                { id: 'theirs', title: 'Theirs', text: 'Theirs.' },
            ],
        });
        await signInAs(editor);
        const { book, edition } = await load(shared);
        const mine = edition.getChapter('mine')!;
        const revised = edition.withRevisedChapter(
            mine,
            mine.withText('Mine, revised.'),
        );
        await updateEdition(book, undefined, revised);
        const path = `${editionPathFor(shared)}/chapters`;
        expect((await readDoc(`${path}/mine`))?.text).toBe('Mine, revised.');
        expect((await readDoc(`${path}/theirs`))?.text).toBe('Theirs.');
    });

    test('creates documents for new chapters and returns their refs', async () => {
        const { book, edition } = await load(bookID);
        const added = edition.withNewChapter();
        const refs = await updateEdition(book, edition, added);
        expect(refs.size).toBe(1);
        const [, ref] = [...refs][0];
        expect(await readDoc(ref.path)).toEqual({ text: '', uids: [] });
        const saved = await readDoc(editionPathFor(bookID));
        expect(saved?.chapters).toHaveLength(3);
    });

    test('deletes documents of removed chapters', async () => {
        const { book, edition } = await load(bookID);
        await updateEdition(book, edition, edition.withoutChapter('two'));
        expect(await listDocIDs(`${editionPathFor(bookID)}/chapters`)).toEqual([
            'one',
        ]);
        const saved = await readDoc(editionPathFor(bookID));
        expect((saved?.chapters as { id: string }[]).map((c) => c.id)).toEqual([
            'one',
        ]);
    });

    test('keeps the book’s copy of the edition’s summary in sync', async () => {
        const { book, edition } = await load(bookID);
        await updateEdition(book, edition, edition.withSummary('A summary.'));
        const saved = await readDoc(`books/${bookID}`);
        expect((saved?.editions as { summary: string }[])[0].summary).toBe(
            'A summary.',
        );
    });

    test('reports failure when the book can’t be updated', async () => {
        // An edition editor saves a change to the edition's summary, which
        // the book mirrors, after losing access to the book itself (here, by
        // the owner removing them mid-session). The edition write is allowed
        // but the book's isn't, so the save must fail rather than report
        // success with the book out of sync.
        await patchDoc(editionPathFor(bookID), {
            uids: ARR(S(owner.uid), S(editor.uid)),
        });
        await setBookAccess(bookID, [owner.uid], [editor.uid]);
        await signInAs(editor);
        const { book, edition } = await load(bookID);
        await setBookAccess(bookID, [owner.uid], []);
        await expect(
            updateEdition(book, edition, edition.withSummary('Changed.')),
        ).rejects.toMatchObject({ code: 'permission-denied' });
    });
});

describe('createNewEdition', () => {
    test('copies chapter text into a new, unpublished, numbered edition', async () => {
        const bookID = `crudedition${unique()}`;
        await seedBook(owner.uid, bookID, {
            published: 1700000000000,
            chapters: [
                { id: 'one', title: 'One', text: 'Published text.' },
                { id: 'two', title: 'Two', text: 'More text.' },
            ],
        });
        await signInAs(owner);
        const { book } = await load(bookID);
        const revised = await createNewEdition(book);

        expect(revised.getEditions()).toHaveLength(2);
        const newPath = revised
            .getEditions()
            .find((e) => e.ref.path !== editionPathFor(bookID))!.ref.path;
        const created = await readDoc(newPath);
        expect(created).toMatchObject({ number: 2, published: null });
        const chapters = created?.chapters as { ref: string; id: string }[];
        const texts = await Promise.all(
            chapters.map(async (c) => (await readDoc(c.ref))?.text),
        );
        expect(texts).toEqual(['Published text.', 'More text.']);
        // The new edition's chapters are its own documents, not the old ones.
        for (const c of chapters) expect(c.ref.startsWith(newPath)).toBe(true);
        // The original is untouched.
        expect(await readDoc(editionPathFor(bookID))).toMatchObject({
            number: 1,
            published: 1700000000000,
        });
    });
});

describe('updateLock', () => {
    let bookID: string;
    beforeEach(async () => {
        bookID = `crudlock${unique()}`;
        await seedBook(owner.uid, bookID, {
            editionEditors: [editor.uid],
            chapters: [{ id: 'one', title: 'One', text: 'Text.' }],
        });
    });

    test('takes and releases a lease', async () => {
        await signInAs(owner);
        const { edition } = await load(bookID);
        expect(await updateLock(edition, owner.uid, 'one', true)).toBe(true);
        expect((await readDoc(editionPathFor(bookID)))?.active).toEqual({
            one: owner.uid,
        });
        const locked = edition.withLock(owner.uid, 'one', true);
        expect(await updateLock(locked, owner.uid, 'one', false)).toBe(false);
        expect((await readDoc(editionPathFor(bookID)))?.active).toEqual({});
    });

    test('does not take a lease someone else holds', async () => {
        await signInAs(owner);
        const { edition: ownersCopy } = await load(bookID);
        await signInAs(editor);
        const { edition: editorsCopy } = await load(bookID);
        expect(await updateLock(editorsCopy, editor.uid, 'one', true)).toBe(
            true,
        );
        // The owner's copy predates the editor's lease.
        await signInAs(owner);
        expect(await updateLock(ownersCopy, owner.uid, 'one', true)).toBe(
            false,
        );
        expect((await readDoc(editionPathFor(bookID)))?.active).toEqual({
            one: editor.uid,
        });
    });

    test('does not overwrite edits made since the edition was loaded', async () => {
        await signInAs(owner);
        const { edition: stale } = await load(bookID);
        // Someone else retitles the edition after this copy was loaded.
        await patchDoc(editionPathFor(bookID), { title: S('Retitled') });
        await updateLock(stale, owner.uid, 'one', true);
        expect((await readDoc(editionPathFor(bookID)))?.title).toBe('Retitled');
    });
});

describe('subdomains', () => {
    test('a draft’s subdomain is taken, even for people who can’t see it', async () => {
        const bookID = `cruddomain${unique()}`;
        const domain = `draft-${unique()}`;
        await seedBook(owner.uid, bookID, {
            domain,
            chapters: [{ id: 'one', title: 'One', text: 'Text.' }],
        });
        await signInAs(editor);
        expect(await isSubdomainAvailable(domain)).toBe(false);
        expect(await isSubdomainAvailable(`free-${unique()}`)).toBe(true);
        // Only signed-in people may ask.
        await signOut(auth!);
        await expect(isSubdomainAvailable(domain)).rejects.toMatchObject({
            code: 'functions/unauthenticated',
        });
    });

    test('a book can be found by subdomain by readers and by its editors', async () => {
        const published = `crudpub${unique()}`;
        const pubDomain = `pub-${unique()}`;
        await seedBook(owner.uid, published, {
            domain: pubDomain,
            published: 1700000000000,
            chapters: [{ id: 'one', title: 'One', text: 'Text.' }],
        });
        const draft = `cruddraft${unique()}`;
        const draftDomain = `draft-${unique()}`;
        await seedBook(owner.uid, draft, {
            domain: draftDomain,
            editionEditors: [editor.uid],
            chapters: [{ id: 'one', title: 'One', text: 'Text.' }],
        });

        const find = async (name: string) => {
            let unsubscribe = () => {};
            const found = await new Promise<string[]>((resolve, reject) => {
                unsubscribe = listenToBooksByName(
                    name,
                    (books) => resolve(books.map((b) => b.getID())),
                    reject,
                );
            });
            unsubscribe();
            return found;
        };

        await signOut(auth!);
        expect(await find(pubDomain)).toEqual([published]);
        expect(await find(draftDomain)).toEqual([]);
        await signInAs(editor);
        expect(await find(draftDomain)).toEqual([draft]);
        await signInAs(owner);
        expect(await find(draftDomain)).toEqual([draft]);
    });
});
