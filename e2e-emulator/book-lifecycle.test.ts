import { expect, test, type Page } from '@playwright/test';
import {
    captureErrors,
    expectNoCycles,
    expectSaved,
    readDoc,
    seedBook,
    setClaims,
    signIn,
    unique,
    uidFor,
    createAccount,
} from './helpers';

// A book's life in the editor: created from /write, retitled, its chapters
// added, reordered, and removed, a new edition made, and the result read
// through the reader's server-rendered pages. Every step is checked in
// Firestore, not just on screen.

type Info = { ref: string; number: number };

async function bookIDFrom(page: Page) {
    await page.waitForURL(/\/write\/[^/]+$/, { timeout: 20000 });
    return new URL(page.url()).pathname.split('/').at(-1)!;
}

async function edition(bookID: string, index = 0) {
    const book = await readDoc(`books/${bookID}`);
    const editions = (book?.editions as Info[]).toSorted(
        (a, b) => a.number - b.number,
    );
    return readDoc(editions[index].ref);
}

const chapterTitles = async (bookID: string) =>
    ((await edition(bookID))?.chapters as { title: string }[]).map(
        (c) => c.title,
    );

test('a new book can be created, retitled, and given chapters', async ({
    page,
}) => {
    const errors = captureErrors(page);
    await signIn(page, `author-${unique()}@example.com`);

    await page.getByRole('button', { name: 'create new book' }).click();
    const bookID = await bookIDFrom(page);
    await expect(page.getByLabel('Book title')).toBeVisible({
        timeout: 20000,
    });

    // Retitling the latest edition also retitles the book. This used to
    // loop forever in an effect cycle.
    const title = page.getByLabel('Book title');
    await title.fill('A Lifecycle');
    await title.press('Enter');
    await expectSaved(page);
    await expect
        .poll(async () => (await readDoc(`books/${bookID}`))?.title)
        .toBe('A Lifecycle');
    await expect
        .poll(async () => (await edition(bookID))?.title)
        .toBe('A Lifecycle');

    // Two more chapters, each with its own text document.
    const add = page.getByRole('button', { name: 'add empty chapter' });
    await add.click();
    await add.click();
    await expectSaved(page);
    await expect.poll(async () => (await chapterTitles(bookID)).length).toBe(3);
    const chapters = (await edition(bookID))?.chapters as { ref: string }[];
    await expect
        .poll(async () =>
            Promise.all(chapters.map(async (c) => !!(await readDoc(c.ref)))),
        )
        .toEqual([true, true, true]);

    expectNoCycles(errors);
});

test('chapters can be reordered and deleted, and stay that way', async ({
    page,
}) => {
    const email = `reorder-${unique()}@example.com`;
    await createAccount(email);
    const uid = await uidFor(email);
    const bookID = `reorder${unique()}`;
    await seedBook(uid, bookID, {
        chapters: [
            { id: 'one', title: 'One', text: 'First.' },
            { id: 'two', title: 'Two', text: 'Second.' },
            { id: 'three', title: 'Three', text: 'Third.' },
        ],
    });
    await signIn(page, email);
    await page.goto(`/write/${bookID}`);

    await page.getByRole('button', { name: 'move chapter One down' }).click();
    await expectSaved(page);
    await expect
        .poll(() => chapterTitles(bookID))
        .toEqual(['Two', 'One', 'Three']);

    await page.getByRole('button', { name: 'delete chapter Three' }).click();
    await page.getByRole('button', { name: 'yes', exact: true }).click();
    await expectSaved(page);
    await expect.poll(() => chapterTitles(bookID)).toEqual(['Two', 'One']);
    // The deleted chapter's text is gone too.
    await expect
        .poll(() =>
            readDoc(`books/${bookID}/editions/${bookID}edition/chapters/three`),
        )
        .toBeUndefined();

    await page.reload();
    await expect(
        page.getByRole('button', { name: 'move chapter Two up' }),
    ).toBeVisible({ timeout: 20000 });
    await expect(
        page.getByRole('button', { name: 'move chapter Three up' }),
    ).toHaveCount(0);
});

test('publishers can make a new edition of a published book, and readers read it', async ({
    page,
}) => {
    const email = `publisher-${unique()}@example.com`;
    await createAccount(email);
    const uid = await uidFor(email);
    await setClaims(uid, { publisher: true });
    const bookID = `published${unique()}`;
    const domain = `lifecycle-${unique()}`;
    await seedBook(uid, bookID, {
        title: 'Published Lifecycle',
        published: 1700000000000,
        domain,
        chapters: [{ id: 'one', title: 'One', text: 'Readable text.' }],
    });

    // Readers can read it by ID and by its subdomain, rendered on the server.
    for (const path of [`/${bookID}`, `/${domain}`]) {
        const response = await page.goto(path);
        expect(response?.status()).toBe(200);
        await expect(
            page.getByText('Published Lifecycle').first(),
        ).toBeVisible();
    }
    await page.goto(`/${bookID}/one`);
    await expect(page.getByText('Readable text.')).toBeVisible({
        timeout: 20000,
    });

    await signIn(page, email);
    await page.goto(`/write/${bookID}/editions`);
    await page.getByRole('button', { name: 'create new edition' }).click();
    await expect
        .poll(
            async () =>
                ((await readDoc(`books/${bookID}`))?.editions as Info[]).length,
        )
        .toBe(2);
    // The new edition is an unpublished draft with the old one's text.
    const draft = await edition(bookID, 1);
    expect(draft).toMatchObject({ number: 2, published: null });
    const [chapter] = draft?.chapters as { ref: string }[];
    await expect
        .poll(async () => (await readDoc(chapter.ref))?.text)
        .toBe('Readable text.');

    // Readers still get the published edition.
    await page.goto(`/${bookID}/one`);
    await expect(page.getByText('Readable text.')).toBeVisible({
        timeout: 20000,
    });
});

test('people without publishing privileges can’t make new editions', async ({
    page,
}) => {
    const email = `nonpublisher-${unique()}@example.com`;
    await createAccount(email);
    const uid = await uidFor(email);
    const bookID = `unprivileged${unique()}`;
    await seedBook(uid, bookID, {
        chapters: [{ id: 'one', title: 'One', text: 'Text.' }],
    });
    await signIn(page, email);
    await page.goto(`/write/${bookID}/editions`);
    await expect(
        page.getByRole('button', { name: 'create new edition' }),
    ).toBeDisabled({ timeout: 20000 });
    await expect(
        page.getByText('You must have publisher privileges'),
    ).toBeVisible();
});
