import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import { describe, expect, test } from 'vitest';

const run = promisify(execFile);

// Smoke test for the book import script: it should load (which exercises its
// bookish-press/Schema self-import and the styleText/randomUUID replacements)
// and print usage when invoked without arguments.
test('import.js prints usage when run with no arguments', async () => {
    // The script imports bookish-press/Schema, which resolves into dist/;
    // build the package first (CI runs `npm run package:build`).
    expect(
        existsSync('dist/src/models/book/Schema.js'),
        'dist/ is missing — run `npm run package:build` first',
    ).toBe(true);

    const result: { code?: number; stdout?: string } = await run('node', [
        'scripts/import.js',
    ]).catch((error: { code?: number; stdout?: string }) => error);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain(
        'usage: node import.js [path-to-book] [bookID]',
    );
});

describe('import.js helpers', async () => {
    // Loaded lazily, after the dist check above, since it imports bookish-press.
    const { substituteSymbols, replaceImageNames, toImportedEdition } =
        await import('../../scripts/import.js');

    test('substitutes every unescaped @symbol', () => {
        expect(
            substituteSymbols('Read @name. Not \\@name. And @name!', {
                name: 'Bookish $1',
            }),
        ).toBe('Read Bookish $1. Not \\@name. And Bookish $1!');
    });

    test('replaces every mention of an image, not just the first', () => {
        const urls = new Map([['a.png', 'https://x/a']]);
        expect(replaceImageNames('|a.png|x|y|z| and |a.png|', urls)).toBe(
            '|https://x/a|x|y|z| and |https://x/a|',
        );
    });

    test('makes a valid platform edition with uploaded image URLs', () => {
        const urls = new Map([['cover.png', 'https://x/cover.png']]);
        const edition = toImportedEdition(
            {
                title: 'Book',
                number: 1,
                summary: '',
                published: null,
                authors: [],
                images: { cover: '|cover.png|A cover.|Cover.|Ada|' },
                description: '',
                chapters: [
                    {
                        id: 'one',
                        title: 'One',
                        image: '|cover.png|x|y|z|',
                    },
                ],
                license: '',
                acknowledgements: '',
                sources: {},
                references: {},
            },
            urls,
            { uids: ['owner'], gtagid: 'G-1' },
        );
        expect(edition.images.cover).toBe(
            '|https://x/cover.png|A cover.|Cover.|Ada|',
        );
        expect(edition.chapters[0].image).toBe('|https://x/cover.png|x|y|z|');
        expect(edition).toMatchObject({
            uids: ['owner'],
            chapteruids: [],
            gtagid: 'G-1',
        });
    });
});
