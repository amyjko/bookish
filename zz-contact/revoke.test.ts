import { expect, test } from '@playwright/test';
import { writeFileSync } from 'fs';
import {
    ARR, S, createAccount, editionPathFor, patchDoc, resetAuth, resetFirestore,
    seedBook, signInLinkFor, uidFor,
} from '../src/tests/support/emulator';

const OUT = process.env.SHOT_DIR!;

test('revocation', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await resetFirestore(); await resetAuth();
    await createAccount('owner@example.com'); await createAccount('chapter-editor@example.com');
    const o = await uidFor('owner@example.com'), c = await uidFor('chapter-editor@example.com');
    await seedBook(o, 'contact', {
        title: 'A Draft Book',
        chapters: [{ id: 'mine', title: 'Editor’s Chapter', text: 'Text the chapter editor may edit.', uids: [o, c] }],
    });

    const dialogs: string[] = [];
    page.on('dialog', (d) => {
        if (d.type() === 'prompt') void d.accept('chapter-editor@example.com');
        else { dialogs.push(d.type()); void d.dismiss(); }
    });
    await page.goto('/login');
    await page.locator('input[type=email]').fill('chapter-editor@example.com');
    await page.locator('input[type=email]').press('Enter');
    await expect(page.getByRole('status')).toContainText('Check your email');
    await page.goto(await signInLinkFor('chapter-editor@example.com'));
    await page.waitForURL('**/write', { timeout: 20000 });

    await page.goto('/write/contact/mine');
    await expect(page.locator('.bookish-text', { hasText: 'may edit' }).first()).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.locator('.bookish-text', { hasText: 'may edit' }).first().click({ position: { x: 5, y: 5 } });
    await page.keyboard.type('NEW: typed as access was revoked. ');
    await expect(page.locator('.bookish-editor').first()).toContainText('NEW: typed');
    await patchDoc(editionPathFor('contact'), { chapteruids: ARR(S(o)) });
    await expect(page.locator('small.status')).toContainText('Not saved', { timeout: 15000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${OUT}/08-after-refusal.png` });

    const notice = page.getByRole('alert').filter({ hasText: 'couldn’t be saved' });
    const hasNotice = (await notice.count()) > 0;
    if (hasNotice) await notice.screenshot({ path: `${OUT}/09-notice.png` });

    // Try to leave.
    await page.goto('/write').catch(() => undefined);
    await page.waitForTimeout(1000);
    const left = new URL(page.url()).pathname === '/write';

    // Discard (branch) or reload (main).
    if (hasNotice && !left) {
        await notice.getByRole('button', { name: 'discard unsaved changes and reload' }).click();
    } else {
        await page.goto('/write/contact/mine');
    }
    await expect(page.getByText('Text the chapter editor may edit.')).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}/10-after-discard.png` });
    writeFileSync(`${OUT}/revoke.json`, JSON.stringify({ hasNotice, dialogs, leftWithoutAsking: left }));
});
