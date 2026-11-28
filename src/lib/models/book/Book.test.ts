import { describe, test, expect } from 'vitest';
import type { DocumentReference } from 'firebase/firestore';
import Book, { type EditionInfo } from './Book';
import { makeEdition } from '../../../tests/fixtures';

function info(
    id: string,
    number: number,
    options: Partial<Omit<EditionInfo, 'ref' | 'number'>> = {},
): EditionInfo {
    return {
        ref: { id } as unknown as DocumentReference,
        summary: '',
        number,
        published: null,
        editionuids: [],
        chapteruids: [],
        ...options,
    };
}

function book(editions: EditionInfo[], uids: string[] = ['owner']) {
    return new Book('b', 'Title', [], '', null, editions, null, uids);
}

describe('toJSON readuids', () => {
    test('is the union of every edition’s edition and chapter uids', () => {
        const json = book([
            info('e1', 1, { editionuids: ['a', 'b'], chapteruids: ['c'] }),
            info('e2', 2, { editionuids: ['b'], chapteruids: ['c', 'd'] }),
        ]).toJSON();
        expect(json.readuids.toSorted()).toEqual(['a', 'b', 'c', 'd']);
    });

    test('has no duplicates', () => {
        const json = book([
            info('e1', 1, { editionuids: ['a', 'a'], chapteruids: ['a'] }),
        ]).toJSON();
        expect(json.readuids).toEqual(['a']);
    });

    test('is empty when no edition grants access', () => {
        expect(book([info('e1', 1)]).toJSON().readuids).toEqual([]);
        expect(book([]).toJSON().readuids).toEqual([]);
    });

    test('does not include book-level editors, who have their own access', () => {
        const json = book(
            [info('e1', 1, { editionuids: ['x'] })],
            ['owner'],
        ).toJSON();
        expect(json.readuids).toEqual(['x']);
        expect(json.uids).toEqual(['owner']);
    });

    test('tracks revisions to an edition’s editors', () => {
        const b = book([info('edition1', 1, { editionuids: ['old'] })]);
        const edition = makeEdition().withEditors(['new']);
        const revised = b.withRevisedEdition(edition, edition);
        expect(revised.toJSON().readuids).toEqual(['new']);
    });

    test('serializes every field', () => {
        const editions = [info('e1', 1, { published: 5 })];
        expect(
            new Book('b', 'T', ['A'], 'D', 'cover', editions, 'sub', [
                'u',
            ]).toJSON(),
        ).toEqual({
            title: 'T',
            authors: ['A'],
            description: 'D',
            cover: 'cover',
            published: true,
            domain: 'sub',
            editions,
            uids: ['u'],
            readuids: [],
        });
    });
});

describe('editions', () => {
    test('keeps editions sorted without mutating the caller’s array', () => {
        const editions = [info('e2', 2), info('e1', 1), info('e3', 3)];
        const b = book(editions);
        expect(b.getEditions().map((e) => e.number)).toEqual([1, 2, 3]);
        expect(editions.map((e) => e.number)).toEqual([2, 1, 3]);
    });

    test('published reflects whether any edition is published', () => {
        expect(book([info('e1', 1)]).published).toBe(false);
        expect(
            book([info('e1', 1), info('e2', 2, { published: 1 })]).published,
        ).toBe(true);
    });

    test('getLatestEditionID', () => {
        expect(
            book([
                info('e2', 2),
                info('e3', 3),
                info('e1', 1),
            ]).getLatestEditionID(),
        ).toBe('e3');
        expect(book([]).getLatestEditionID()).toBeUndefined();
    });

    test('getLatestPublishedEditionID', () => {
        expect(
            book([
                info('e3', 3),
                info('e2', 2, { published: 100 }),
                info('e1', 1, { published: 50 }),
            ]).getLatestPublishedEditionID(),
        ).toBe('e2');
        expect(
            book([info('e1', 1)]).getLatestPublishedEditionID(),
        ).toBeUndefined();
    });

    test('getEditionNumberID', () => {
        const b = book([info('e1', 1), info('e2', 2)]);
        expect(b.getEditionNumberID(2)).toBe('e2');
        expect(b.getEditionNumberID(3)).toBeUndefined();
    });

    test('withRevisedEdition replaces the edition with the same number', () => {
        const b = book([info('edition1', 1), info('e2', 2)]);
        const previous = makeEdition();
        const revised = previous.withSummary('New summary');
        const newBook = b.withRevisedEdition(previous, revised);
        expect(newBook.getEditions().map((e) => e.summary)).toEqual([
            'New summary',
            '',
        ]);
        expect(b.getEditions()[0].summary).toBe('');
    });

    test('withRevisedEdition ignores unknown or ref-less editions', () => {
        const b = book([info('e2', 2)]);
        const previous = makeEdition();
        expect(b.withRevisedEdition(previous, previous)).toBe(b);
        expect(
            book([info('edition1', 1)]).withRevisedEdition(
                previous,
                previous.withRef(undefined),
            ),
        ).toBeInstanceOf(Book);
    });
});

describe('subdomains', () => {
    test('withSubdomain sets, and empty clears', () => {
        const b = book([]);
        expect(b.getSubdomain()).toBeNull();
        const named = b.withSubdomain('amy');
        expect(named.getSubdomain()).toBe('amy');
        expect(named.hasSubdomain('amy')).toBe(true);
        expect(named.withSubdomain('').getSubdomain()).toBeNull();
        expect(b.getSubdomain()).toBeNull();
    });
});
