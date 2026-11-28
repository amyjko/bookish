/**
 * What BookLoader shows when it can't show a book. A missing book and a
 * draft someone can't open are not errors, and say which they are; only a
 * failure to reach the book is shown as an error.
 */
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import BookLoaderHarness from './BookLoaderHarness.svelte';
import { installRouteTestShims } from './shims';

const scenario = vi.hoisted(() => ({
    outcome: 'missing' as 'missing' | 'private' | 'failed' | 'found',
}));

vi.mock('$app/state', () => ({
    page: {
        route: { id: '/(app)/write/[bookid]' },
        params: { bookid: 'somebook' },
        url: new URL('http://localhost/write/somebook'),
    },
}));
vi.mock('$app/navigation', () => ({ goto: () => Promise.resolve() }));

vi.mock('#lib/models/Firebase.js', () => ({
    app: undefined,
    auth: {
        onAuthStateChanged: (callback: (user: unknown) => void) => {
            callback({
                uid: 'someuser',
                email: 'someone@example.com',
                getIdTokenResult: () => Promise.resolve({ claims: {} }),
            });
            return () => undefined;
        },
        signOut: () => Promise.resolve(),
        currentUser: { uid: 'someuser' },
    },
    db: undefined,
    storage: undefined,
    functions: undefined,
}));

vi.mock('#lib/models/CRUD.js', async () => {
    const { makeBook } = await import('./fixtures');
    return {
        listenToBooksByName: (
            _name: string,
            react: (books: unknown[]) => void,
        ) => {
            queueMicrotask(() => react([]));
            return () => undefined;
        },
        listenToBookWithID: (
            _id: string,
            react: (book: unknown) => void,
            error: (e: { code: string }) => void,
        ) => {
            queueMicrotask(() => {
                if (scenario.outcome === 'missing') react(null);
                else if (scenario.outcome === 'found') react(makeBook());
                else
                    error({
                        code:
                            scenario.outcome === 'private'
                                ? 'permission-denied'
                                : 'unavailable',
                    });
            });
            return () => undefined;
        },
        getUserEmails: () => Promise.resolve(new Map()),
        updateBook: () => Promise.resolve(),
        updateEdition: () => Promise.resolve(new Map()),
        updateLock: () => Promise.resolve(true),
    };
});

beforeAll(installRouteTestShims);

async function show(outcome: typeof scenario.outcome) {
    scenario.outcome = outcome;
    const screen = render(BookLoaderHarness);
    for (let i = 0; i < 10; i++) await tick();
    await new Promise((r) => setTimeout(r, 20));
    return screen;
}

test('a missing book is a title page, not an error', async () => {
    const screen = await show('missing');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'No book here',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('link', { name: 'Go to your books' })).toBeTruthy();
});

test('a draft someone can’t open says it’s private, not that it’s missing', async () => {
    const screen = await show('private');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'A private draft',
    );
    expect(screen.container.textContent).toContain('only its authors can open');
    expect(screen.queryByRole('alert')).toBeNull();
});

test('only a failure to reach the book is an error', async () => {
    const screen = await show('failed');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Couldn’t load this book');
    expect(alert.textContent).toContain('unavailable');
});

test('a book that loads shows its pages', async () => {
    const screen = await show('found');
    expect(screen.getByTestId('loaded')).toBeTruthy();
});
