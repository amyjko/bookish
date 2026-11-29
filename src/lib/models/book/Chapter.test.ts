import { describe, test, expect } from 'vitest';
import Chapter from './Chapter';
import { makeEdition } from '../../../tests/fixtures';

function chapter(
    text: string | null,
    forthcoming = false,
    authors: string[] = [],
) {
    return new Chapter(
        undefined,
        'c',
        'Title',
        authors,
        null,
        true,
        forthcoming,
        undefined,
        text,
        [],
    );
}

const edition = makeEdition();

describe('getIndex', () => {
    test('indexes uncommon words with surrounding context', () => {
        const index = chapter('Zebras graze. Zebras run.').getIndex(edition);
        expect(Object.keys(index).toSorted()).toEqual([
            'graze',
            'run',
            'zebras',
        ]);
        expect(index.zebras.length).toBe(2);
    });

    test('left context excludes the matched word, even at the start', () => {
        const index = chapter('Zebras graze quietly.').getIndex(edition);
        const [first] = index.zebras;
        expect(first.match).toBe('Zebras');
        expect(first.left).toBe('');
        expect(first.right).toBe(' graze quietly.');
        const [graze] = index.graze;
        expect(graze.left).toBe('Zebras ');
        expect(graze.match).toBe('graze');
    });

    test('right context excludes the matched word, even at the end', () => {
        const index = chapter('Look at zebras').getIndex(edition);
        const [last] = index.zebras;
        expect(last.left).toBe('Look at ');
        expect(last.match).toBe('zebras');
        expect(last.right).toBe('');
    });

    test('context is limited to ten tokens on either side', () => {
        const words =
            'one two three four five six seven eight nine ten eleven twelve target thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty';
        const [match] = chapter(words).getIndex(edition).target;
        expect(match.left).toBe('eight nine ten eleven twelve ');
        expect(match.right).toBe(
            ' thirteen fourteen fifteen sixteen seventeen',
        );
    });

    test('skips common, short, -ly, and contracted words', () => {
        const index = chapter(
            'The cat quickly went to the store, didn’t it?',
        ).getIndex(edition);
        expect(Object.keys(index).toSorted()).toEqual(['cat', 'store']);
    });

    test('indexes possessives under the word they belong to', () => {
        // Keeping apostrophes in words (so contractions aren't split into
        // fragments like "didn") must not drop possessives from the index.
        const index = chapter(
            "A children’s librarian, Apple’s software, and the students’ work. Also James's book.",
        ).getIndex(edition);
        expect(Object.keys(index)).toEqual(
            expect.arrayContaining([
                'children',
                'apple',
                'students',
                'james',
                'librarian',
            ]),
        );
        // The match shows the word as written.
        expect(index.children[0].match).toBe('children’s');
    });

    test('indexes quoted words and names with apostrophes, but not contractions', () => {
        const index = chapter(
            "Also called ‘motherboard’, said ‘hello’ to D’Ignazio and O'Leary, but they’re and we’ll aren’t words.",
        ).getIndex(edition);
        const words = Object.keys(index);
        expect(words).toEqual(
            expect.arrayContaining([
                'motherboard',
                'hello',
                'd’ignazio',
                'o’leary', // the parser curls straight apostrophes
            ]),
        );
        for (const contraction of [
            'they’re',
            'we’ll',
            'aren’t',
            'they',
            'aren',
        ])
            expect(words).not.toContain(contraction);
    });

    test('indexes words that are also names of built-in object properties', () => {
        // The index was a plain object, so "constructor" found an inherited
        // function instead of a list, and the index page crashed.
        const index = chapter(
            'The constructor’s toString and valueOf, then hasOwnProperty and __proto__ and constructor again.',
        ).getIndex(edition);
        expect(index.constructor).toHaveLength(2);
        expect(index.tostring).toHaveLength(1);
        expect(index.valueof).toHaveLength(1);
        expect(index.hasownproperty).toHaveLength(1);
    });

    test('is empty when the text is not loaded', () => {
        expect(chapter(null).getIndex(edition)).toEqual({});
    });
});

describe('word counts and reading time', () => {
    test('counts words', () => {
        expect(chapter('One two three.').getWordCount(edition)).toBe(3);
    });

    test('ignores leading, trailing, and repeated whitespace', () => {
        expect(chapter('  One   two  ').getWordCount(edition)).toBe(2);
        expect(chapter('# Header\n\nOne two').getWordCount(edition)).toBe(3);
    });

    test('an empty chapter has no words', () => {
        expect(chapter('').getWordCount(edition)).toBe(0);
    });

    test('is undefined when the text is not loaded', () => {
        expect(chapter(null).getWordCount(edition)).toBeUndefined();
        expect(chapter(null).getReadingTime(edition)).toBeUndefined();
    });

    test('reading time is at least a minute at 150 words per minute', () => {
        const words = (n: number) => Array(n).fill('word').join(' ');
        expect(chapter(words(10)).getReadingTime(edition)).toBe(1);
        expect(chapter(words(300)).getReadingTime(edition)).toBe(2);
        expect(chapter(words(1000)).getReadingTime(edition)).toBe(7);
        expect(chapter(words(300), true).getReadingTime(edition)).toBeNull();
    });
});

describe('authors', () => {
    const c = chapter('', false, ['A', 'B', 'C']);

    test('withRenamedAuthor', () => {
        expect(c.withRenamedAuthor(1, 'Z').getAuthors()).toEqual([
            'A',
            'Z',
            'C',
        ]);
        expect(c.withRenamedAuthor(1, 'B')).toBe(c);
        expect(c.withRenamedAuthor(-1, 'Z')).toBe(c);
        expect(c.withRenamedAuthor(3, 'Z')).toBe(c);
        expect(c.getAuthors()).toEqual(['A', 'B', 'C']);
    });

    test('withoutAuthor', () => {
        expect(c.withoutAuthor(0).getAuthors()).toEqual(['B', 'C']);
        expect(c.withoutAuthor(2).getAuthors()).toEqual(['A', 'B']);
        expect(c.withoutAuthor(3)).toBe(c);
        expect(c.withoutAuthor(-1)).toBe(c);
        expect(c.getAuthors()).toEqual(['A', 'B', 'C']);
    });

    test('withAuthor appends without mutating', () => {
        expect(c.withAuthor('D').getAuthors()).toEqual(['A', 'B', 'C', 'D']);
        expect(c.getAuthors()).toEqual(['A', 'B', 'C']);
    });
});

describe('toJSON/fromJSON', () => {
    test('round trips metadata but not text', () => {
        const c = new Chapter(
            undefined,
            'id',
            'T',
            ['A'],
            'img',
            false,
            true,
            'S',
            'text',
            ['u'],
        );
        const json = c.toJSON();
        expect(json).toEqual({
            id: 'id',
            title: 'T',
            authors: ['A'],
            image: 'img',
            numbered: false,
            forthcoming: true,
            section: 'S',
            uids: ['u'],
        });
        const restored = Chapter.fromJSON(json);
        expect(restored.toJSON()).toEqual(json);
        expect(restored.getText()).toBeNull();
    });

    test('defaults numbered to true', () => {
        const restored = Chapter.fromJSON({
            id: 'id',
            title: 'T',
            authors: [],
            image: null,
            uids: [],
        } as unknown as Parameters<typeof Chapter.fromJSON>[0]);
        expect(restored.isNumbered()).toBe(true);
        expect(restored.isForthcoming()).toBe(false);
    });
});
