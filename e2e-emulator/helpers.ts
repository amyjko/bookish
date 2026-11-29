import { expect, type Page } from '@playwright/test';
import { signInLinkFor, uidFor } from '../src/tests/support/emulator';

// The REST helpers that arrange emulator state are shared with the vitest
// emulator project; these are the browser-facing helpers on top of them.
export * from '../src/tests/support/emulator';

/** Collect page errors and console errors for later assertions. */
export function captureErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (message) => {
        if (message.type() === 'error')
            errors.push('console: ' + message.text());
    });
    return errors;
}

/** Assert that no Svelte effect cycles occurred. */
export function expectNoCycles(errors: string[]) {
    expect(
        errors.filter((e) => e.includes('effect_update_depth_exceeded')),
    ).toEqual([]);
}

/**
 * Sign in through the auth emulator's email link flow: submit the login form,
 * fetch the out-of-band link from the emulator, rewrite its target to the
 * app under test, and follow it through /confirm.
 */
export async function signIn(page: Page, email: string) {
    // Accept the "confirm your email" prompt if localStorage was lost.
    // (Only that prompt: tests handle other dialogs, like leave-page checks.)
    page.on('dialog', (dialog) => {
        if (dialog.type() === 'prompt') void dialog.accept(email);
    });

    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[type=email]').press('Enter');
    await expect(page.getByRole('status')).toContainText('Check your email');

    const link = await signInLinkFor(email);

    await page.goto(link, { waitUntil: 'domcontentloaded' });
    await page.waitForURL('**/write', { timeout: 15000 });
    return uidFor(email);
}

/** Open a chapter's editor and wait for the editable body to be ready. */
export async function openChapterEditor(
    page: Page,
    bookID: string,
    chapterID: string,
    errors: string[] = [],
) {
    await page.goto(`/write/${bookID}/${chapterID}`, {
        waitUntil: 'domcontentloaded',
    });
    try {
        await page.waitForSelector('.bookish-chapter-body', {
            timeout: 20000,
        });
    } catch (error) {
        const body = ((await page.textContent('body')) ?? '')
            .replace(/\s+/g, ' ')
            .slice(0, 400);
        throw new Error(
            `Chapter editor did not render. Page: ${body}\nConsole: ${errors
                .slice(0, 5)
                .join('\n')}`,
            { cause: error },
        );
    }
    // Wait for the streamed chapter text and the editor (or, for people who
    // can't edit it, the read-only body) to mount, and for the save status
    // to settle after the edition loads.
    await expect(
        page
            .locator(
                '.chapter-content .bookish-editor, .chapter-content .bookish-chapter-body',
            )
            .first(),
    ).toBeVisible({ timeout: 20000 });
    await expectSaved(page);
}

/**
 * Wait for a full save round-trip after an edit: the status must first leave
 * Saved (Changed/Saving), then return to it, then a beat for the Firestore
 * listener echo to land. Editing again before the echo arrives can lose the
 * newer local edits to the echoed snapshot — a pre-existing race in the
 * edition listener — so tests pace their edit phases with this.
 */
export async function waitForSaveRoundtrip(page: Page) {
    const status = page.locator('small.status');
    await expect(status).not.toContainText('Saved', { timeout: 5000 });
    await expect(status).toContainText('Saved', { timeout: 15000 });
    await page.waitForTimeout(400);
}

/** The save status indicator in the header; wait for a completed save.
 *  (Persistence is asserted separately by reloading; this just waits for
 *  the debounced save pipeline to settle.) */
export async function expectSaved(page: Page) {
    await expect(page.locator('small.status')).toContainText('Saved', {
        timeout: 15000,
    });
}
