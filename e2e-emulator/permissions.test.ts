import { expect, test } from '@playwright/test';
import {
    createAccount,
    openChapterEditor,
    seedBook,
    signIn,
    uidFor,
    unique,
} from './helpers';

// What people without full access to a book see: strangers, readers of a
// draft, and chapter editors. Rules enforce access in the database
// (src/tests/rules.emu.test.ts); these check the pages handle it.

async function arrange() {
    const owner = `perm-owner-${unique()}@example.com`;
    const chapterEditor = `perm-chapter-${unique()}@example.com`;
    const stranger = `perm-stranger-${unique()}@example.com`;
    for (const email of [owner, chapterEditor, stranger])
        await createAccount(email);
    const ownerUID = await uidFor(owner);
    const chapterUID = await uidFor(chapterEditor);
    const bookID = `perm${unique()}`;
    await seedBook(ownerUID, bookID, {
        title: 'Private Draft',
        chapters: [
            {
                id: 'mine',
                title: 'Mine',
                text: 'The chapter editor’s chapter.',
                uids: [ownerUID, chapterUID],
            },
            {
                id: 'theirs',
                title: 'Theirs',
                text: 'Secret owner text.',
                uids: [ownerUID],
            },
        ],
    });
    return { owner, chapterEditor, stranger, bookID };
}

test('strangers can’t open a draft in the editor', async ({ page }) => {
    const { stranger, bookID } = await arrange();
    await signIn(page, stranger);
    await page.goto(`/write/${bookID}`);
    await expect(
        page.getByRole('heading', { name: 'A private draft' }),
    ).toBeVisible({
        timeout: 20000,
    });
    await expect(page.getByText('Secret owner text.')).toHaveCount(0);
});

test('readers see a draft as coming soon, without its text', async ({
    page,
}) => {
    const { bookID } = await arrange();
    const response = await page.goto(`/${bookID}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByText('Coming soon.')).toBeVisible();
    const html = await page.content();
    expect(html).not.toContain('Secret owner text.');
    expect(html).not.toContain('The chapter editor’s chapter.');
});

test('chapter editors can edit only their own chapters', async ({ page }) => {
    const { chapterEditor, bookID } = await arrange();
    await signIn(page, chapterEditor);

    await openChapterEditor(page, bookID, 'mine');
    await expect(
        page
            .getByRole('textbox')
            .filter({ hasText: 'The chapter editor’s chapter.' }),
    ).toHaveCount(1);

    await openChapterEditor(page, bookID, 'theirs');
    await expect(page.getByText('Secret owner text.')).toBeVisible();
    await expect(
        page.getByRole('textbox').filter({ hasText: 'Secret owner text.' }),
    ).toHaveCount(0);
});

test('signing out returns to the login page and ends editing', async ({
    page,
}) => {
    const { owner, bookID } = await arrange();
    await signIn(page, owner);
    await page.goto('/email');
    await page.getByRole('button', { name: 'logout of your account' }).click();
    await page.waitForURL('**/login');
    // Signing out finishes when Firebase removes the stored user, which can
    // land after the page has moved on; wait for it rather than for the UI.
    await expect
        .poll(
            () =>
                page.evaluate(
                    () =>
                        new Promise<number>((resolve) => {
                            const open = indexedDB.open(
                                'firebaseLocalStorageDb',
                            );
                            open.onerror = () => resolve(0);
                            open.onsuccess = () => {
                                const db = open.result;
                                if (
                                    !db.objectStoreNames.contains(
                                        'firebaseLocalStorage',
                                    )
                                )
                                    return resolve(0);
                                const count = db
                                    .transaction('firebaseLocalStorage')
                                    .objectStore('firebaseLocalStorage')
                                    .count();
                                count.onsuccess = () => resolve(count.result);
                                count.onerror = () => resolve(0);
                            };
                        }),
                ),
            { timeout: 15000 },
        )
        .toBe(0);
    await page.goto(`/write/${bookID}`);
    await expect(page.getByText('Secret owner text.')).toHaveCount(0);
    await page.goto('/write');
    await expect(page.getByText('Login to write.')).toBeVisible({
        timeout: 20000,
    });
});

test('text typed as access is revoked stays on screen, ready to copy', async ({
    page,
    context,
}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { owner, chapterEditor, bookID } = await arrange();
    await signIn(page, chapterEditor);
    await openChapterEditor(page, bookID, 'mine');

    await page
        .locator('.bookish-text', { hasText: 'chapter editor’s chapter' })
        .first()
        .click({ position: { x: 5, y: 5 } });
    await page.keyboard.type('Typed as access ends. ');
    const editor = page.locator('.chapter-content .bookish-editor').first();
    await expect(editor).toContainText('Typed as access ends.');

    // The owner removes this editor before the save goes out.
    // (As the app does: from the chapter, the edition, and the book.)
    const ownerUID = await uidFor(owner);
    await seedBook(ownerUID, bookID, {
        title: 'Private Draft',
        chapters: [
            {
                id: 'mine',
                title: 'Mine',
                text: 'The chapter editor’s chapter.',
                uids: [ownerUID],
            },
            {
                id: 'theirs',
                title: 'Theirs',
                text: 'Secret owner text.',
                uids: [ownerUID],
            },
        ],
    });

    await expect(page.locator('small.status')).toContainText('Not saved', {
        timeout: 15000,
    });
    const notice = page.getByRole('alert').filter({
        hasText: 'couldn’t be saved',
    });
    await expect(notice).toBeVisible();
    // Firestore's rollback of the refused write must not erase the text.
    await page.waitForTimeout(3000);
    await expect(editor).toContainText('Typed as access ends.');

    await notice.getByRole('button', { name: 'copy unsaved text' }).click();
    await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toContain('Typed as access ends.');

    // Leaving the page asks first...
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
        dialogs.push(dialog.type());
        void dialog.dismiss();
    });
    await page.goto('/write').catch(() => undefined);
    expect(dialogs).toEqual(['beforeunload']);
    await expect(editor).toContainText('Typed as access ends.');

    // ...but discarding doesn't ask again. Without access, the draft no
    // longer loads, and nothing claims unsaved changes.
    await notice
        .getByRole('button', { name: 'discard unsaved changes and reload' })
        .click();
    await expect(
        page.getByRole('heading', { name: 'A private draft' }),
    ).toBeVisible({
        timeout: 20000,
    });
    expect(dialogs).toEqual(['beforeunload']);
    await expect(
        page.getByRole('alert').filter({ hasText: 'couldn’t be saved' }),
    ).toHaveCount(0);
});
