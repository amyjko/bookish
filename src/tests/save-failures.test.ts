/**
 * The (app) layout's save pipeline when Firebase misbehaves: writes that
 * fail, writes that are slow, and edits that arrive mid-save. Firestore is
 * replaced by a fake that applies updateEdition's diffing the way the real
 * one does, so each test can check what would actually be stored.
 */
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import type Book from '#lib/models/book/Book.js';
import type Edition from '#lib/models/book/Edition.js';
import SaveHarness from './SaveHarness.svelte';
import { installRouteTestShims } from './shims';
import { makeBook, makeEdition } from './fixtures';

const backend = vi.hoisted(() => ({
    /** Chapter text as stored, by chapter ID. */
    stored: new Map<string, string>(),
    /** Edition titles as stored. */
    title: undefined as string | undefined,
    /** How many upcoming edition/book writes should fail. */
    editionFailures: 0,
    /** The code failed writes report. */
    failureCode: 'unavailable',
    bookFailures: 0,
    /** If set, edition writes wait for this before completing. */
    gate: undefined as Promise<void> | undefined,
    editionWrites: 0,
    bookWrites: 0,
}));

vi.mock('$app/state', () => ({
    page: {
        route: { id: '/(app)/write/[bookid]' },
        params: {},
        url: new URL('http://localhost/write'),
    },
}));
vi.mock('$app/navigation', () => ({ goto: () => Promise.resolve() }));

vi.mock('#lib/models/CRUD.js', () => ({
    getUserEmails: () => Promise.resolve(new Map()),
    updateLock: () => Promise.resolve(true),
    updateBook: async () => {
        backend.bookWrites++;
        if (backend.bookFailures > 0) {
            backend.bookFailures--;
            throw Object.assign(new Error('unavailable'), {
                code: 'unavailable',
            });
        }
    },
    // Like the real updateEdition: chapter text is written only when it
    // differs from the previously saved edition's.
    updateEdition: async (
        _book: Book,
        previous: Edition | undefined,
        next: Edition,
    ) => {
        backend.editionWrites++;
        if (backend.gate) await backend.gate;
        if (backend.editionFailures > 0) {
            backend.editionFailures--;
            throw Object.assign(new Error(backend.failureCode), {
                code: backend.failureCode,
            });
        }
        for (const chapter of next.chapters) {
            const before = previous?.getChapter(chapter.id)?.text;
            if (chapter.text !== null && chapter.text !== before)
                backend.stored.set(chapter.id, chapter.text);
        }
        backend.title = next.getTitle();
        return new Map();
    },
}));

vi.mock('#lib/models/Firebase.js', () => ({
    app: undefined,
    auth: {
        onAuthStateChanged: (callback: (user: unknown) => void) => {
            callback({ uid: 'someuser' });
            return () => undefined;
        },
        signOut: () => Promise.resolve(),
        currentUser: { uid: 'someuser' },
    },
    db: undefined,
    storage: undefined,
    functions: undefined,
}));

beforeAll(installRouteTestShims);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    backend.stored.clear();
    backend.title = undefined;
    backend.editionFailures = 0;
    backend.failureCode = 'unavailable';
    backend.bookFailures = 0;
    backend.gate = undefined;
    backend.editionWrites = 0;
    backend.bookWrites = 0;
});

afterEach(() => {
    vi.useRealTimers();
});

/** Let debounces, retries, and pending writes run. */
async function wait(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    await tick();
}

function withText(edition: Edition, text: string) {
    const chapter = edition.getChapter('chapter1')!;
    return edition.withRevisedChapter(chapter, chapter.withText(text));
}

async function mount() {
    const book = makeBook();
    const original = makeEdition();
    const screen = render(SaveHarness, {
        props: { book, edition: original },
    });
    // The first save establishes what's stored.
    await wait(1500);
    const status = () => screen.getByTestId('status').textContent;
    return { screen, book, original, status };
}

test('text from a failed save is still saved by the next one', async () => {
    const { screen, original, status } = await mount();

    expect(backend.editionWrites).toBe(1);
    backend.editionFailures = 1;
    const edited = withText(original, 'Edited during an outage.');
    await screen.rerender({ edition: edited });
    await wait(1500);
    expect(backend.editionWrites).toBe(2);
    expect(status()).toBe('Error');

    // A later, unrelated edit saves successfully...
    await screen.rerender({ edition: edited.withTitle('Retitled') });
    await wait(1500);
    // ...and must carry the chapter text the failed save didn't store.
    expect(backend.title).toBe('Retitled');
    expect(backend.stored.get('chapter1')).toBe('Edited during an outage.');
    expect(status()).toBe('Saved');
});

test('a failed save is retried until it succeeds', async () => {
    const { screen, original, status } = await mount();

    backend.editionFailures = 2;
    await screen.rerender({ edition: withText(original, 'Keep trying.') });
    await wait(1500);
    expect(status()).toBe('Error');

    // No further edits: the pipeline must retry on its own.
    await wait(60000);
    expect(backend.stored.get('chapter1')).toBe('Keep trying.');
    expect(status()).toBe('Saved');
});

test('retitling an edition saves without an effect cycle', async () => {
    const { screen, original, status } = await mount();
    await screen.rerender({ edition: original.withTitle('Retitled') });
    await wait(1500);
    expect(backend.title).toBe('Retitled');
    expect(status()).toBe('Saved');
});

test('a failed book save is reported, not shown as saved', async () => {
    const { screen, book, status } = await mount();

    backend.bookFailures = 1;
    await screen.rerender({ book: book.withTitle('New title') });
    await wait(1500);
    expect(status()).toBe('Error');

    // And it's retried.
    const writes = backend.bookWrites;
    await wait(60000);
    expect(backend.bookWrites).toBeGreaterThan(writes);
    expect(status()).toBe('Saved');
});

test('edits made while a save is in flight are saved too', async () => {
    const { screen, original, status } = await mount();

    let open = () => {};
    backend.gate = new Promise<void>((resolve) => (open = resolve));
    const first = withText(original, 'First draft.');
    await screen.rerender({ edition: first });
    await wait(1500);
    expect(status()).toBe('Saving');

    // Typing continues while the first save is still waiting on the network.
    await screen.rerender({ edition: withText(first, 'Second draft.') });
    await wait(10);
    backend.gate = undefined;
    open();
    await wait(3000);

    expect(backend.stored.get('chapter1')).toBe('Second draft.');
    expect(status()).toBe('Saved');
});

test('a save refused for lack of permission stays refused, without a retry storm', async () => {
    const { screen, original, status } = await mount();

    // Access was revoked: every write from now on is refused.
    backend.failureCode = 'permission-denied';
    backend.editionFailures = 1000;
    const edited = withText(original, 'Can’t be saved.');
    await screen.rerender({ edition: edited });
    await wait(1500);
    expect(status()).toBe('Error');
    const writes = backend.editionWrites;

    // Firestore rolls back the refused write, which arrives as a snapshot of
    // the stored edition; that must not set off another refused save.
    await screen.rerender({ edition: original.withTitle(original.getTitle()) });
    await screen.rerender({ edition: edited.withTitle(edited.getTitle()) });
    await wait(60000);
    expect(backend.editionWrites - writes).toBeLessThanOrEqual(2);
    expect(status()).toBe('Error');

    // A real edit is still attempted.
    const before = backend.editionWrites;
    await screen.rerender({ edition: withText(edited, 'Another try.') });
    await wait(1500);
    expect(backend.editionWrites).toBe(before + 1);
    expect(status()).toBe('Error');
});

test('a refused save keeps the text that couldn’t be saved, for copying', async () => {
    const { screen, original } = await mount();
    const unsaved = () =>
        JSON.parse(screen.getByTestId('unsaved').textContent ?? 'null');

    // A transient failure isn't a refusal: it's retried, so nothing to copy.
    backend.editionFailures = 1;
    await screen.rerender({ edition: withText(original, 'Flaky.') });
    await wait(1500);
    expect(unsaved()).toBeNull();
    await wait(5000);

    backend.failureCode = 'permission-denied';
    backend.editionFailures = 1;
    await screen.rerender({ edition: withText(original, 'Refused text.') });
    await wait(1500);
    expect(unsaved()).toEqual({
        chapters: [{ title: 'Chapter One', text: 'Refused text.' }],
    });

    // Once a save succeeds, there's nothing left to rescue.
    await screen.rerender({ edition: withText(original, 'Saved at last.') });
    await wait(1500);
    expect(unsaved()).toBeNull();
});

test('people with no role on a book never try to save it', async () => {
    // Opening a book you can't edit used to attempt a save that the rules
    // refused, showing Not saved (and now the unsaved-text notice) to someone
    // who had changed nothing.
    const book = makeBook().withEditors(['someoneelse']);
    // The fixture's chapter has no editors; take the edition from this user too.
    const viewers = makeEdition().withEditors(['someoneelse']);
    const screen = render(SaveHarness, { props: { book, edition: viewers } });
    await wait(1500);
    await screen.rerender({ edition: viewers.withTitle('Touched') });
    await wait(1500);
    expect(backend.editionWrites).toBe(0);
    expect(backend.bookWrites).toBe(0);
    expect(screen.getByTestId('status').textContent).toBe('Saved');
    expect(screen.getByTestId('unsaved').textContent).toBe('null');
});
