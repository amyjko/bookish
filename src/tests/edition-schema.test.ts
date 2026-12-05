import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import {
    LocalEditionSchema,
    PlatformEditionSchema,
    ThemeSchema,
    toPlatformEdition,
    type LocalEdition,
} from '#lib/models/book/EditionSchema.js';
import Schema from '#lib/models/book/Schema.js';
import * as Themes from '#lib/models/book/Theme.js';
import Edition from '#lib/models/book/Edition.js';
import { bookRef, editionRef } from './fixtures';

/** A book.json that uses every field. */
const full: LocalEdition = {
    title: 'A Full Book',
    number: 2,
    summary: 'Every field.',
    published: 1700000000000,
    authors: ['Ada Demo'],
    images: {
        cover: '|cover.png|A cover.|The cover.|Ada|',
        media: null,
        unknown: '|lost.png|Lost.|Nowhere.|Ada|',
    },
    headers: { references: 'Works cited', chapters: 'Contents' },
    description: 'A book.',
    chapters: [
        { id: 'one', title: 'One', image: null },
        {
            id: 'two',
            title: 'Two',
            image: '|two.png|Two.|The second.|Ada|',
            authors: ['Grace Example'],
            numbered: false,
            forthcoming: true,
            section: 'Part One',
        },
    ],
    license: 'CC BY 4.0',
    acknowledgements: 'Thanks.',
    tags: ['demo'],
    sources: { cacm: 'Communications of the ACM' },
    references: {
        text: 'Plain text reference.',
        apa: [
            'Ko, A.',
            2024,
            'A title',
            '#cacm',
            'https://example.com',
            'A note.',
        ],
        nourl: ['Ko, A.', '2023', 'Another', 'Somewhere', null],
    },
    symbols: { name: 'Bookish' },
    glossary: {
        word: { phrase: 'word', definition: 'A word.', synonyms: ['term'] },
    },
    theme: Themes.SeriousTheme,
    base: '/books/full',
    gtagid: null,
};

/** The fewest fields a book.json can have. */
const minimal = {
    title: 'Minimal',
    number: 1,
    summary: '',
    published: null,
    authors: [],
    images: {},
    description: '',
    chapters: [{ id: 'only', title: 'Only', image: null }],
    license: '',
    acknowledgements: '',
    sources: {},
    references: {},
};

/** Paths of the problems a schema finds, for readable assertions. */
const problems = (result: { error?: { issues: { path: PropertyKey[] }[] } }) =>
    (result.error?.issues ?? []).map((issue) => issue.path.join('.'));

describe('LocalEditionSchema', () => {
    test('accepts a book.json using every field, and a minimal one', () => {
        expect(problems(LocalEditionSchema.safeParse(full))).toEqual([]);
        expect(problems(LocalEditionSchema.safeParse(minimal))).toEqual([]);
    });

    test.each([
        ['an unknown top-level field', { extra: true }, ''],
        [
            'a chapter id with punctuation',
            { chapters: [{ id: 'one-1', title: 'x', image: null }] },
            'chapters.0.id',
        ],
        [
            'an image that isn’t an embed',
            { images: { cover: 'cover.png' } },
            'images.cover',
        ],
        [
            'a reference URL that isn’t a URL',
            { references: { r: ['a', '2020', 't', 's', 'not a url'] } },
            'references.r',
        ],
        // #310: the theme used to be any object.
        [
            'a misspelled theme color',
            {
                theme: {
                    ...Themes.BookishTheme,
                    dark: { ...Themes.BookishTheme.dark, linkColour: '#fff' },
                },
            },
            'theme.dark',
        ],
    ])('rejects %s', (_, change, at) => {
        const result = LocalEditionSchema.safeParse({ ...minimal, ...change });
        expect(result.success).toBe(false);
        expect(problems(result).some((p) => p.startsWith(at))).toBe(true);
    });

    test('every default theme is a valid theme', () => {
        for (const [name, theme] of Object.entries(Themes))
            if (typeof theme === 'object')
                expect(
                    ThemeSchema.safeParse(theme).error?.issues ?? [],
                    name,
                ).toEqual([]);
    });
});

describe('PlatformEditionSchema', () => {
    test('accepts a book.json made into a platform edition', () => {
        for (const local of [full, minimal])
            expect(
                problems(
                    PlatformEditionSchema.safeParse(
                        toPlatformEdition(LocalEditionSchema.parse(local), {
                            uids: ['owner'],
                        }),
                    ),
                ),
            ).toEqual([]);
    });

    test('accepts what the app stores, less its references', () => {
        const platform = toPlatformEdition(full, { uids: ['owner'] });
        const edition = Edition.fromJSON(editionRef, { ...platform, bookRef });
        const { bookRef: _, ...stored } = edition.toObject();
        expect(problems(PlatformEditionSchema.safeParse(stored))).toEqual([]);
    });

    test('fills in what a book.json leaves out', () => {
        const platform = toPlatformEdition(LocalEditionSchema.parse(minimal));
        expect(platform).toMatchObject({
            tags: [],
            symbols: {},
            glossary: {},
            theme: null,
            base: null,
            gtagid: null,
            uids: [],
            chapteruids: [],
            active: {},
            chapters: [
                {
                    id: 'only',
                    authors: [],
                    numbered: true,
                    forthcoming: false,
                    uids: [],
                },
            ],
        });
    });
});

/** bookish-press/Schema, compiled the way bookish-reader 0.6 and earlier validated books. */
const validate = (() => {
    const ajv = new Ajv({
        strictTuples: false,
        allErrors: true,
        allowUnionTypes: true,
    });
    addFormats(ajv);
    return ajv.compile(Schema);
})();

describe('the generated JSON Schema', () => {
    test('accepts the same books', () => {
        for (const book of [full, minimal]) {
            validate(book);
            expect(validate.errors ?? []).toEqual([]);
        }
    });

    test('rejects an unknown field and a bad chapter id', () => {
        expect(validate({ ...minimal, extra: true })).toBe(false);
        expect(
            validate({
                ...minimal,
                chapters: [{ id: 'one-1', title: 'x', image: null }],
            }),
        ).toBe(false);
    });
});

/**
 * The books bookish publishes, where they're checked out on Amy's machine.
 * Elsewhere (CI) these are skipped; the fixtures above still run.
 */
const code = path.join(homedir(), 'Code');
const realBooks = [
    'cooperative-software-development',
    'design-methods',
    'foundations-of-information',
    'informatics-teaching-guide',
    'user-interface-software-and-technology',
    'critically-conscious-computing/editions/1',
    'critically-conscious-computing/editions/2',
    'bookish-reader/example',
].map((book) => path.join(code, book, 'book.json'));

describe('real books', () => {
    test.each(realBooks)('%s is valid, in both schemas', (file) => {
        if (!existsSync(file)) return;
        const book = JSON.parse(readFileSync(file, 'utf8'));
        expect(problems(LocalEditionSchema.safeParse(book))).toEqual([]);
        validate(book);
        expect(validate.errors ?? []).toEqual([]);
        expect(
            problems(
                PlatformEditionSchema.safeParse(
                    toPlatformEdition(LocalEditionSchema.parse(book)),
                ),
            ),
        ).toEqual([]);
    });
});
