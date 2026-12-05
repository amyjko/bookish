import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { writable } from 'svelte/store';
import ImageChooser from './ImageChooser.svelte';
import { BOOK } from '#lib/components/page/Contexts.js';
import type { Image } from '#lib/models/book/BookMedia.js';

function image(name: string): Image {
    return {
        url: `https://example.com/${name}.png`,
        thumb: `https://example.com/${name}-thumb.png`,
        ref: {} as Image['ref'],
    };
}

// A book whose media reports the given images, as BookMedia.notify does.
function bookWith(images: Image[]) {
    const media = {
        notify: (observer: (images: Image[]) => void) => observer(images),
        stopNotifying: () => undefined,
    };
    return writable({ getMedia: () => media });
}

beforeEach(() => {
    // jsdom never loads images, so thumbnails would stay in their loading
    // state; load every image right away instead.
    vi.stubGlobal(
        'Image',
        class {
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            set src(_: string) {
                queueMicrotask(() => this.onload?.());
            }
        },
    );
});

afterEach(() => vi.unstubAllGlobals());

async function renderChooser(images: Image[]) {
    const screen = render(ImageChooser, {
        props: { select: () => undefined, selection: '' },
        context: new Map<symbol, unknown>([[BOOK, bookWith(images)]]),
    });
    await tick();
    await new Promise((resolve) => setTimeout(resolve));
    await tick();
    return screen;
}

// Regression: sorting the images in place inside the template mutated state
// during rendering, which crashed the editor whenever a book had images.
test('lists a book’s images sorted by URL without mutating state', async () => {
    const images = [image('zebra'), image('apple'), image('mango')];
    const screen = await renderChooser(images);

    const alts = screen
        .getAllByRole('img')
        .map((img) => img.getAttribute('alt'));
    expect(alts).toEqual([
        'Image named https://example.com/apple.png',
        'Image named https://example.com/mango.png',
        'Image named https://example.com/zebra.png',
    ]);
    // The book's own list is left in its original order.
    expect(images.map((i) => i.url)).toEqual([
        'https://example.com/zebra.png',
        'https://example.com/apple.png',
        'https://example.com/mango.png',
    ]);
});

test('says so when a book has no images', async () => {
    const screen = await renderChooser([]);
    expect(screen.getByText('No images uploaded')).toBeTruthy();
});
