import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { existsSync } from 'node:fs';
import { readLocalEdition } from './LocalBook';

const book = {
    title: 'A Book',
    number: 1,
    summary: '',
    published: null,
    authors: [],
    images: {},
    description: '',
    chapters: [
        { id: 'one', title: 'One', image: null },
        { id: 'two', title: 'Two', image: null, uids: ['kept'] },
    ],
    license: '',
    acknowledgements: '',
    sources: {},
    references: {},
};

let dir: string;
let spec: string;

/** Write a book folder: book.json (or raw text) and the given chapter files. */
function write(json: unknown, files: Record<string, string> | null) {
    writeFileSync(spec, typeof json === 'string' ? json : JSON.stringify(json));
    if (files === null) return;
    mkdirSync(path.join(dir, 'chapters'));
    for (const [name, text] of Object.entries(files))
        writeFileSync(path.join(dir, 'chapters', name), text);
}

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'bookish-local-'));
    spec = path.join(dir, 'book.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('readLocalEdition', () => {
    test('reads a valid book and its chapter text', () => {
        write(book, {
            'one.bd': 'First.',
            'two.bd': 'Second.',
            'notes.txt': 'ignored',
        });
        const result = readLocalEdition(spec);
        expect(result.errors).toEqual([]);
        expect(result.edition?.title).toBe('A Book');
        // As written, not reordered to the schema's order.
        expect(JSON.stringify(result.edition)).toBe(JSON.stringify(book));
        expect([...result.chapters]).toEqual([
            ['one', 'First.'],
            ['two', 'Second.'],
        ]);
    });

    test('keeps chapter fields the schema doesn’t name', () => {
        write(book, { 'one.bd': '', 'two.bd': '' });
        expect(readLocalEdition(spec).edition?.chapters[1]).toMatchObject({
            uids: ['kept'],
        });
    });

    test('reports a chapter with no text', () => {
        write(book, { 'one.bd': 'First.' });
        expect(readLocalEdition(spec).errors).toEqual([
            'Chapter "two" has no text. Is there a chapters/two.bd?',
        ]);
    });

    test('reports a .bd file that matches no chapter', () => {
        write(book, { 'one.bd': '', 'two.bd': '', 'three.bd': '' });
        expect(readLocalEdition(spec).errors).toEqual([
            "chapters/three.bd doesn't match any chapter ID in book.json.",
        ]);
    });

    test('reports a missing chapters folder', () => {
        write(book, null);
        const result = readLocalEdition(spec);
        expect(result.edition).toBeUndefined();
        expect(result.errors[0]).toMatch(/no chapters\/ folder/);
    });

    test('reports invalid JSON and a missing book.json', () => {
        write('{ "title": ', {});
        expect(readLocalEdition(spec).errors[0]).toMatch(/isn't valid JSON/);
        expect(readLocalEdition(path.join(dir, 'nope.json')).errors[0]).toMatch(
            /There's no/,
        );
    });

    test('reports where book.json breaks the schema', () => {
        write({ ...book, extra: 1, chapters: [{ id: 'a-b', title: 'x' }] }, {});
        const { edition, errors } = readLocalEdition(spec);
        expect(edition).toBeUndefined();
        expect(errors).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^book\.json: /),
                expect.stringMatching(/^chapters\.0\.id: /),
                expect.stringMatching(/^chapters\.0\.image: /),
            ]),
        );
    });
});

/** The books bookish publishes, when they're checked out (not in CI). */
const code = path.join(homedir(), 'Code');
describe.each([
    'cooperative-software-development',
    'design-methods',
    'foundations-of-information',
    'informatics-teaching-guide',
    'user-interface-software-and-technology',
    'critically-conscious-computing/editions/1',
    'critically-conscious-computing/editions/2',
    'bookish-reader/example',
])('%s', (book) => {
    const spec = path.join(code, book, 'book.json');
    test.runIf(existsSync(spec))('reads without errors', () => {
        const result = readLocalEdition(spec);
        expect(result.errors).toEqual([]);
        expect(result.chapters.size).toBe(result.edition?.chapters.length);
    });
});
