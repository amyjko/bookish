import { expect, test } from '@playwright/test';
import { captureErrors, expectNoCycles, seedBook } from './helpers';

// Previews on /read link to a book's editions, which readers see on the
// contents page. The address they used to link to redirects there.
test('readers can reach a book’s editions', async ({ page }) => {
    const errors = captureErrors(page);
    await seedBook('someone', 'editionsbook', {
        title: 'Book With Editions',
        published: 1700000000000,
        domain: 'editionsbook-name',
        chapters: [{ id: 'one', title: 'One', text: 'Some text.' }],
    });
    const heading = page.getByRole('heading', {
        name: 'Editions',
        exact: true,
    });

    await page.goto('/read', { waitUntil: 'domcontentloaded' });
    await page
        .locator('.book-preview', { hasText: 'Book With Editions' })
        .getByRole('link', { name: 'Editions', exact: true })
        .click();
    await expect(page).toHaveURL(/\/editionsbook-name#editions$/);
    await expect(heading).toBeInViewport();
    await expect(page.locator('section.edition')).toHaveCount(1);

    await page.goto('/editionsbook-name/editions');
    await expect(page).toHaveURL(/\/editionsbook-name#editions$/);
    await expect(heading).toBeInViewport();

    expectNoCycles(errors);
});
