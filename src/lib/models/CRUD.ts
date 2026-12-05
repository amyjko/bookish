import { auth, db, functions } from './Firebase';
import {
    collection,
    getDocs,
    getDoc,
    setDoc,
    doc,
    addDoc,
    query,
    where,
    deleteDoc,
    deleteField,
    runTransaction,
    type DocumentReference,
    type FirestoreError,
    type QueryFieldFilterConstraint,
    onSnapshot,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import Edition from './book/Edition';
import type Chapter from './book/Chapter';
import type { EditionSpecification } from './book/Edition';
import Book, { type EditionInfo } from './book/Book';
import type { BookSpecification } from './book/Book';
import type { Unsubscribe } from 'firebase/auth';

function editionPath(bookID: string, editionID: string) {
    return `books/${bookID}/editions/${editionID}`;
}

const NO_DATABASE_CONNECTION = 'Not connected to database';

///////////////
//// READ BOOKS
///////////////

/** Called when a listener fails, e.g. because the rules deny access or the
 *  connection is lost. Listeners stop after an error. */
export type ListenError = (error: FirestoreError) => void;

/** Report listener failures somewhere visible when the caller doesn't. */
const logListenError: ListenError = (error) =>
    console.error('Listener failed', error);

function toBooks(docs: { id: string; data: () => unknown }[]): Book[] {
    return docs.map((doc) =>
        Book.fromJSON(doc.id, doc.data() as BookSpecification),
    );
}

/**
 * Listen to the books matching all of the given constraints. Security rules
 * only allow queries they can prove return readable books, so every query
 * must be constrained by publication or by the reader's own role.
 */
function listenToBooks(
    constraints: QueryFieldFilterConstraint[],
    react: (books: Book[]) => void,
    error: ListenError = logListenError,
): Unsubscribe {
    if (!db) throw NO_DATABASE_CONNECTION;
    return onSnapshot(
        query(collection(db, 'books'), ...constraints),
        (snapshot) => react(toBooks(snapshot.docs)),
        error,
    );
}

export function listenToPublishedBooks(
    react: (books: Book[]) => void,
    error?: ListenError,
): Unsubscribe {
    return listenToBooks([where('published', '==', true)], react, error);
}

export function listenToEditableBooks(
    userID: string,
    react: (books: Book[]) => void,
    error?: ListenError,
): Unsubscribe {
    return listenToBooks(
        [where('uids', 'array-contains', userID)],
        react,
        error,
    );
}

export function listenToPartiallyEditableBooks(
    userID: string,
    react: (books: Book[]) => void,
    error?: ListenError,
): Unsubscribe {
    return listenToBooks(
        [where('readuids', 'array-contains', userID)],
        react,
        error,
    );
}

/**
 * Listen to the books with the given subdomain that the current user may
 * read: published ones, and drafts they collaborate on. That takes three
 * queries, since rules can't prove an unconstrained domain query is safe;
 * results are merged, and reported once each query has answered.
 */
export function listenToBooksByName(
    name: string,
    react: (books: Book[]) => void,
    error: ListenError = logListenError,
): Unsubscribe {
    const uid = auth?.currentUser?.uid;
    const named = where('domain', '==', name);
    const constraints: QueryFieldFilterConstraint[][] = [
        [named, where('published', '==', true)],
        ...(uid
            ? [
                  [named, where('uids', 'array-contains', uid)],
                  [named, where('readuids', 'array-contains', uid)],
              ]
            : []),
    ];
    const results: (Book[] | undefined)[] = constraints.map(() => undefined);
    let failed = false;
    const unsubscribes = constraints.map((constraint, index) =>
        listenToBooks(
            constraint,
            (books) => {
                results[index] = books;
                if (failed || results.some((r) => r === undefined)) return;
                const byID = new Map<string, Book>();
                for (const book of results.flat())
                    if (book) byID.set(book.getID(), book);
                react([...byID.values()]);
            },
            (e) => {
                if (failed) return;
                failed = true;
                error(e);
            },
        ),
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
}

export function listenToBookWithID(
    id: string,
    react: (book: Book | null) => void,
    error: ListenError = logListenError,
): Unsubscribe {
    if (!db) throw NO_DATABASE_CONNECTION;
    return onSnapshot(
        doc(db, 'books', id),
        (doc) => {
            if (!doc.metadata.hasPendingWrites)
                react(
                    doc.exists()
                        ? Book.fromJSON(id, doc.data() as BookSpecification)
                        : null,
                );
        },
        error,
    );
}

export function listenToEdition(
    bookID: string,
    editionID: string,
    react: (edition: Edition | null) => void,
    error: ListenError = logListenError,
): Unsubscribe {
    if (!db) throw NO_DATABASE_CONNECTION;

    return onSnapshot(
        doc(db, 'books', bookID, 'editions', editionID),
        (doc) => {
            if (!doc.metadata.hasPendingWrites)
                react(
                    doc.exists()
                        ? Edition.fromJSON(
                              doc.ref,
                              doc.data() as EditionSpecification,
                          )
                        : null,
                );
        },
        error,
    );
}

export function listenToChapters(
    bookID: string,
    editionID: string,
    react: (chapters: [DocumentReference, string][]) => void,
    error: ListenError = logListenError,
): Unsubscribe {
    if (!db) throw NO_DATABASE_CONNECTION;

    return onSnapshot(
        collection(db, 'books', bookID, 'editions', editionID, 'chapters'),
        (docs) => {
            const chapters: [DocumentReference, string][] = [];
            // For each chapter in the book, if the doc exists and it's not a pending local write, send updated chapters to the front end.
            docs.forEach((doc) => {
                // We propagate pending writes to cycle back local edits to the client.
                if (doc.exists())
                    // If the chapter text is somehow null, set it to an empty string.
                    // This accounts for previous defects that could lead to null.
                    chapters.push([doc.ref, doc.data().text ?? '']);
            });
            react(chapters);
        },
        error,
    );
}

/////////////////
//// MANAGE USERS
/////////////////

/** Hit the authentication database to get user emails. */
export async function getUserEmails(
    uids: string[],
): Promise<Map<string, string> | null> {
    if (!functions) throw Error('Not connected to Firebase functions.');

    // The function only answers signed-in users, and a page load can get here
    // before Firebase has restored the sign-in, so wait for it.
    await auth?.authStateReady();
    if (!auth?.currentUser) return null;

    const getUserEmails = httpsCallable<
        { uids: string[] },
        Record<string, string>
    >(functions, 'getUserEmailsGen2');

    const result = await getUserEmails({
        uids,
    });

    return new Map(Object.entries(result.data));
}

export async function createUser(email: string): Promise<string | null> {
    if (!functions) throw Error('Not connected to Firebase functions.');

    const createUserWithEmail = httpsCallable<{ email: string }, string>(
        functions,
        'createUserWithEmailGen2',
    );

    const result = await createUserWithEmail({
        email,
    });

    return result.data;
}

export async function createBook(userID: string): Promise<string> {
    if (!db) throw Error("Can't create book, not connected to Firebase.");

    // Create a new book
    const newBookData: BookSpecification = {
        title: 'Untitled',
        authors: [],
        description: '',
        cover: null,
        published: false,
        domain: null,
        editions: [],
        uids: [userID],
        readuids: [],
    };

    // Create the book
    const bookRef = await addDoc(collection(db, 'books'), newBookData);

    // Create a model to store it.
    let book = Book.fromJSON(bookRef.id, newBookData);

    // Make a new default edition with a single chapter with this user id.
    let newEdition = new Edition(
        bookRef,
        undefined,
        [],
        'Untitled',
        [],
        1,
        '',
        null,
        {},
        undefined,
        '',
        [],
        'All rights reserved.',
        '',
        [],
        {},
        {},
        {},
        {},
        null,
        null,
        {},
        null,
    ).withNewChapter();

    // Add the edition to the editions collection in the database so we can get an edition ref.
    const editionRef = await addDoc(
        collection(db, 'books', bookRef.id, 'editions'),
        newEdition.toObject(),
    );

    // Remember the ref.
    newEdition = newEdition.withRef(editionRef);

    // Now replicate the edition info in the book. We dodge type checking here because we know with certainty
    // that the ref was just added the line before.
    const info = newEdition.getInfo();
    if (info) book = book.withEditions([info]);

    // Update the book with the edition info.
    await updateBook(book);

    // Update all of the changes to the edition in Firestore, persisting the refs and chapter text.
    await updateEdition(book, undefined, newEdition);

    // Return the book id
    return bookRef.id;
}

export async function createNewEdition(book: Book): Promise<Book> {
    if (!db) throw Error("Can't create new edition, no Firebase connection.");

    // Get the latest draft.
    const latestEditionID = book.getLatestEditionID();
    if (latestEditionID === undefined) throw 'No editions on this book';

    const latestDraftDoc = await getDoc(
        doc(db, 'books', book.id, 'editions', latestEditionID),
    );
    const latestDraftData: EditionSpecification | undefined =
        latestDraftDoc.exists()
            ? (latestDraftDoc.data() as EditionSpecification | undefined)
            : undefined;

    // No latest draft? Return the book as is.
    if (latestDraftData === undefined) return book;

    const latestDraft = Edition.fromJSON(latestDraftDoc.ref, latestDraftData);

    // Make a copy without chapter and edition refs, because we want to create new ones,
    // with an incremented edition number, as an unpublished draft (only
    // publishers may create published editions, and a new edition isn't).
    let newEdition = latestDraft
        .withoutRefs()
        .withIncrementedEditionNumber()
        .asPublished(false);

    // Create a copy of the existing draft as a new edition.
    const newEditionRef = await addDoc(
        collection(db, 'books', book.id, 'editions'),
        newEdition.toObject(),
    );

    // Remember the new edition's ref.
    newEdition = newEdition.withRef(newEditionRef);

    // Add the chapter text of the existing edition into the new edition's chapters, so it gets copied over. We have to do this because the chapter text is stored in the chapter documents, not the edition document.
    const textByID = new Map<string, string>();
    for (const chapter of latestDraft.chapters) {
        if (chapter.ref === undefined) continue;
        const chapterDoc = await getDoc(chapter.ref);
        if (!chapterDoc.exists()) continue;
        const chapterData = chapterDoc.data();
        if (!chapterData || typeof chapterData.text !== 'string') continue;
        textByID.set(chapter.id, chapterData.text);
    }
    newEdition = newEdition.withChapters(
        newEdition.chapters.map((c) => {
            const text = textByID.get(c.id) ?? '';
            return c.withText(text);
        }),
    );

    // Save the edition, creating chapter text as necessary, using the edition sync function.
    await updateEdition(book, undefined, newEdition);

    // Put the new edition in the book.
    book = book.withEditions([
        newEdition.getInfo() as EditionInfo,
        ...book.getEditions(),
    ]);

    // Update the book.
    await updateBook(book);

    return book;
}

/**
 * Take (lock) or release a lease on some content of an edition, so two
 * people don't edit it at once. Only the edition's `active` field is written,
 * in a transaction, so a lease can't overwrite edits made elsewhere since the
 * edition was loaded, and can't be taken while someone else holds it.
 * Returns whether the caller holds the lease afterwards.
 */
export async function updateLock(
    edition: Edition,
    uid: string,
    content: string,
    lock: boolean,
): Promise<boolean> {
    if (!db) throw NO_DATABASE_CONNECTION;
    const database = db;
    const editionRef = edition.editionRef;
    if (editionRef === undefined) return false;
    const ref = doc(database, editionPath(edition.bookRef.id, editionRef.id));

    return runTransaction(database, async (transaction) => {
        const current = await transaction.get(ref);
        const active = (current.data()?.active ?? {}) as Record<string, string>;
        const holder = active[content];
        if (lock) {
            if (holder === uid) return true;
            if (holder !== undefined) return false;
            transaction.update(ref, { [`active.${content}`]: uid });
            return true;
        } else {
            if (holder === uid)
                transaction.update(ref, {
                    [`active.${content}`]: deleteField(),
                });
            return false;
        }
    });
}

/**
 * Persists the edition in the database, creating and deleting chapters as necessary.
 * returns a map of DocumentReferences for new chapters so they can be persisted client side.
 */
/** Whether two lists hold the same strings, in any order. */
function sameMembers(a: string[], b: string[]) {
    const set = new Set(a);
    return a.length === b.length && b.every((x) => set.has(x));
}

export async function updateEdition(
    book: Book,
    previousEdition: Edition | undefined,
    newEdition: Edition,
): Promise<Map<string, DocumentReference>> {
    if (!db) throw Error("Can't update edition, not connected to Firebase.");

    // Get the reference to the edition, fail if we don't have one.
    const editionRef = newEdition.getEditionRef();
    if (!editionRef) throw Error('Book given has no ID');

    const newChapterRefs = new Map<string, DocumentReference>();

    // Only write chapters this user may edit, as the rules require: book
    // owners and edition editors may write any chapter, a chapter's editors
    // only theirs. Text in other chapters can't have been edited here, but a
    // save with no previous edition to compare with would otherwise rewrite it.
    const uid = auth?.currentUser?.uid;
    const editsEveryChapter =
        uid !== undefined && (newEdition.isEditor(uid) || book.isEditor(uid));
    const mayEdit = (chapter: Chapter) =>
        editsEveryChapter || (uid !== undefined && chapter.isEditor(uid));

    // Create any new chapters that aren't in the current edition, and update text if it changed.
    for (const newChapter of newEdition.chapters) {
        if (newChapter.ref === undefined) {
            // Make the new chapter's text.
            const newChapterRef = await addDoc(
                collection(
                    db,
                    editionPath(newEdition.bookRef.id, editionRef.id),
                    'chapters',
                ),
                // If the new chapter has null text, set it to empty string.
                // Its editors are copied here for the Firestore rules.
                { text: newChapter.text ?? '', uids: newChapter.uids },
            );

            // Add the ref of the new chapter to the revised chapter.
            newEdition = newEdition.withRevisedChapter(
                newChapter,
                newChapter.withRef(newChapterRef),
            );

            // Map the chapter ref to it's id.
            newChapterRefs.set(newChapter.id, newChapterRef);
        }
        // Skip chapters this user can't edit.
        else if (!mayEdit(newChapter)) continue;
        // If we have a previous version, did the text or the chapter's editors
        // change? If so, update them. Merge, so that a text save leaves the
        // document's editors as they are: the rules only let chapter editors
        // save text, not change who edits.
        else {
            const previousChapter =
                previousEdition === undefined
                    ? undefined
                    : previousEdition.getChapterByRef(newChapter.ref);
            const changes: { text?: string; uids?: string[] } = {};
            // A null chapter text means that we haven't loaded it yet from the
            // database, so we only set it if it's not null.
            if (
                newChapter.text !== null &&
                (previousChapter === undefined ||
                    newChapter.text !== previousChapter.text)
            )
                changes.text = newChapter.text;
            if (
                previousChapter !== undefined &&
                !sameMembers(previousChapter.uids, newChapter.uids)
            )
                changes.uids = newChapter.uids;
            if (Object.keys(changes).length > 0)
                await setDoc(
                    doc(
                        db,
                        editionPath(newEdition.bookRef.id, editionRef.id),
                        'chapters',
                        newChapter.ref.id,
                    ),
                    changes,
                    { merge: true },
                );
        }
    }

    // Remove any chapters from Firebase that are removed.
    if (previousEdition) {
        for (const previousChapter of previousEdition.chapters) {
            if (
                previousChapter.ref &&
                newEdition.getChapterByRef(previousChapter.ref) === undefined
            ) {
                await deleteDoc(previousChapter.ref);
            }
        }
    }

    // If the edition's summary info changed, update it.
    if (previousEdition !== undefined) {
        const previousInfo = previousEdition.getInfo();
        const newInfo = newEdition.getInfo();
        if (previousInfo && newInfo) {
            const previousKeys = Object.keys(
                previousInfo,
            ) as (keyof EditionInfo)[];
            const newKeys = Object.keys(newInfo) as (keyof EditionInfo)[];
            if (
                previousKeys.length !== newKeys.length ||
                !previousKeys.every((key) => previousInfo[key] === newInfo[key])
            ) {
                await updateBook(
                    book.withRevisedEdition(previousEdition, newEdition),
                );
            }
        }
    }

    // Finally, update the edition's document.
    await setDoc(
        doc(db, editionPath(newEdition.bookRef.id, editionRef.id)),
        newEdition.toObject(),
    );

    return newChapterRefs;
}

export async function updateBook(book: Book): Promise<void> {
    if (!db) throw Error("Can't update book, not connected to Firebase.");

    await setDoc(doc(db, 'books', book.getID()), book.toJSON());
}

/**
 * Whether no book has claimed this subdomain yet. Drafts aren't readable by
 * everyone, so this asks a function that can see every book.
 */
export async function isSubdomainAvailable(
    subdomain: string,
): Promise<boolean> {
    if (!functions) throw Error('Not connected to Firebase.');
    const check = httpsCallable<{ domain: string }, { available: boolean }>(
        functions,
        'isSubdomainAvailableGen2',
    );
    return (await check({ domain: subdomain })).data.available;
}
