import { describe, test, expect } from 'vitest';
import type { DocumentReference } from 'firebase/firestore';
import Edition from './Edition';
import * as fixtures from '../../../tests/fixtures';
import Chapter from './Chapter';
import Reference from './Reference';
import FormatNode from '../chapter/FormatNode';
import { bookRef, editionRef, makeEdition } from '../../../tests/fixtures';

function chapter(
    id: string,
    options: {
        text?: string | null;
        numbered?: boolean;
        forthcoming?: boolean;
        uids?: string[];
        ref?: string;
    } = {},
) {
    return Chapter.fromJSON({
        ref:
            options.ref === undefined
                ? undefined
                : ({ id: options.ref } as unknown as DocumentReference),
        id,
        title: id.toUpperCase(),
        authors: [],
        image: null,
        numbered: options.numbered ?? true,
        forthcoming: options.forthcoming ?? false,
        text: options.text === undefined ? `Text of ${id}.` : options.text,
        uids: options.uids ?? [],
    });
}

function withChapters(...chapters: Chapter[]) {
    return makeEdition().withChapters(chapters);
}

function ids(edition: Edition) {
    return edition.getChapters().map((c) => c?.getID());
}

describe('toObject/fromJSON', () => {
    test('round trips every field', () => {
        const original = makeEdition({
            ko2020: ['Ko, A.', '2020', 'A title', 'A source', 'url', 'sum'],
            note: 'An _informal_ reference',
        })
            .withChapters([
                chapter('one', { uids: ['a', 'b'] }),
                chapter('two', { uids: ['b', 'c'], numbered: false }),
            ])
            .withTitle('Title')
            .withAuthors(['Ann', 'Bob'])
            .withSummary('Summary')
            .withAcknowledgements('Thanks')
            .setLicense('CC')
            .withGTag('G-123')
            .withDefinition('term', 'Term', 'A term', ['terms'])
            .withHeader('references', 'Works cited');

        const spec = original.toObject();
        expect(spec.bookRef).toBe(bookRef);
        expect(spec.title).toBe('Title');
        expect(spec.authors).toEqual(['Ann', 'Bob']);
        expect(spec.summary).toBe('Summary');
        expect(spec.acknowledgements).toBe('Thanks');
        expect(spec.license).toBe('CC');
        expect(spec.gtagid).toBe('G-123');
        expect(spec.uids).toEqual(['someuser']);
        expect(spec.chapteruids.toSorted()).toEqual(['a', 'b', 'c']);
        expect(spec.references.ko2020).toEqual([
            'Ko, A.',
            '2020',
            'A title',
            'A source',
            'url',
            'sum',
        ]);
        expect(spec.references.note).toBe('An _informal_ reference');
        expect(spec.headers?.references).toBe('Works cited');
        // Chapter text is stored separately, not in the edition.
        expect(spec.chapters[0]).not.toHaveProperty('text');

        const restored = Edition.fromJSON(editionRef, spec);
        expect(restored.toObject()).toEqual(spec);
        expect(restored.getEditionRef()).toBe(editionRef);
        expect(restored.getReference('ko2020')).toBeInstanceOf(Reference);
        expect(restored.getReference('note')).toBeInstanceOf(FormatNode);
    });

    test('an empty base is stored as null', () => {
        expect(makeEdition().toObject().base).toBeNull();
    });

    test('fills defaults for missing optional collections', () => {
        const spec = makeEdition().toObject();
        const partial = { ...spec } as Partial<typeof spec>;
        delete partial.tags;
        delete partial.sources;
        delete partial.references;
        delete partial.symbols;
        delete partial.glossary;
        const restored = Edition.fromJSON(editionRef, partial as typeof spec);
        expect(restored.getTags()).toEqual([]);
        expect(restored.getReferences()).toEqual({});
        expect(restored.getGlossary()).toEqual({});
        expect(restored.getSymbols()).toEqual({});
    });
});

describe('parseReference', () => {
    const edition = makeEdition().withChapters([]);

    test('parses a string as formatted text', () => {
        const ref = Edition.parseReference('x', 'Some _text_', edition);
        expect(ref).toBeInstanceOf(FormatNode);
        expect((ref as FormatNode).toBookdown()).toBe('Some _text_');
    });

    test('parses a complete APA list', () => {
        const ref = Edition.parseReference(
            'X',
            ['A', '2000', 'T', 'S', 'U', 'Sum'],
            edition,
        ) as Reference;
        expect(ref.toList()).toEqual(['A', '2000', 'T', 'S', 'U', 'Sum']);
        expect(ref.citationID).toBe('x');
    });

    test('tolerates lists with fewer than four fields', () => {
        const ref = Edition.parseReference(
            'x',
            ['A', '2000'],
            edition,
        ) as Reference;
        expect(ref.toList()).toEqual(['A', '2000', '', '', '', '']);
        expect(
            (Edition.parseReference('y', [], edition) as Reference).toList(),
        ).toEqual(['', '', '', '', '', '']);
    });

    test('resolves #source shorthands', () => {
        const withSources = new Edition(
            bookRef,
            editionRef,
            [],
            't',
            [],
            1,
            '',
            null,
            {},
            undefined,
            '',
            [],
            '',
            '',
            [],
            { chi: 'ACM CHI' },
            { a: ['A', '2000', 'T', '#chi'], b: ['A', '2000', 'T', '#nope'] },
            {},
            {},
            null,
            null,
            {},
            null,
        );
        expect((withSources.getReference('a') as Reference).source).toBe(
            'ACM CHI',
        );
        expect((withSources.getReference('b') as Reference).source).toBe(
            '#nope',
        );
    });
});

describe('chapter list edits', () => {
    const edition = withChapters(chapter('a'), chapter('b'), chapter('c'));

    test('withMovedChapter moves up and down', () => {
        expect(ids(edition.withMovedChapter('b', -1))).toEqual(['b', 'a', 'c']);
        expect(ids(edition.withMovedChapter('b', 1))).toEqual(['a', 'c', 'b']);
    });

    test('withMovedChapter ignores moves past either end', () => {
        expect(edition.withMovedChapter('a', -1)).toBe(edition);
        expect(edition.withMovedChapter('c', 1)).toBe(edition);
    });

    test('withMovedChapter ignores unknown chapters', () => {
        expect(edition.withMovedChapter('nope', 1)).toBe(edition);
        expect(edition.withMovedChapter('nope', 2)).toBe(edition);
        expect(ids(edition.withMovedChapter('nope', 1))).toEqual([
            'a',
            'b',
            'c',
        ]);
    });

    test('withMovedChapter does not mutate the original', () => {
        edition.withMovedChapter('a', 1);
        expect(ids(edition)).toEqual(['a', 'b', 'c']);
    });

    test('withoutChapter removes only the named chapter', () => {
        expect(ids(edition.withoutChapter('b'))).toEqual(['a', 'c']);
        expect(edition.withoutChapter('nope')).toBe(edition);
        expect(ids(edition)).toEqual(['a', 'b', 'c']);
    });

    test('withNewChapter picks an unused ID', () => {
        const one = withChapters(chapter('chapter1'), chapter('chapter2'));
        const added = one.withNewChapter();
        expect(ids(added)).toEqual(['chapter1', 'chapter2', 'chapter3']);
        const newChapter = added.getChapter('chapter3');
        expect(newChapter?.getTitle()).toBe('Untitled Chapter');
        expect(newChapter?.getText()).toBe('');
        expect(newChapter?.getRef()).toBeUndefined();
        expect(newChapter?.isNumbered()).toBe(true);
        // Fills gaps.
        expect(ids(withChapters(chapter('chapter2')).withNewChapter())).toEqual(
            ['chapter2', 'chapter1'],
        );
    });
});

describe('withRevisedChapter', () => {
    test('replaces the edited chapter', () => {
        const a = chapter('a');
        const edition = withChapters(a, chapter('b'));
        const revised = edition.withRevisedChapter(a, a.withTitle('New'));
        expect(revised.getChapter('a')?.getTitle()).toBe('New');
        expect(edition.getChapter('a')?.getTitle()).toBe('A');
    });

    test('rewrites links to a renamed chapter in other chapters', () => {
        const a = chapter('a', { text: 'Hi.' });
        const b = chapter('b', {
            text: 'See [this|a] and [that|a:label] but not [x|ab] or [y|ba].',
        });
        const edition = withChapters(a, b);
        const revised = edition.withRevisedChapter(a, a.withChapterID('z'));
        expect(revised.getChapter('b')?.getText()).toBe(
            'See [this|z] and [that|z:label] but not [x|ab] or [y|ba].',
        );
        expect(ids(revised)).toEqual(['z', 'b']);
    });

    test('rewrites self-links inside the renamed chapter', () => {
        const a = chapter('a', { text: 'See [above|a:top].' });
        const edition = withChapters(a);
        const renamed = a.withChapterID('z');
        const revised = edition.withRevisedChapter(a, renamed);
        expect(revised.getChapter('z')?.getText()).toBe('See [above|z:top].');
    });

    test('treats regex characters in chapter IDs literally', () => {
        const a = chapter('a.b', { text: '' });
        const b = chapter('b', { text: 'See [x|a.b] and [y|aXb].' });
        const revised = withChapters(a, b).withRevisedChapter(
            a,
            a.withChapterID('c'),
        );
        expect(revised.getChapter('b')?.getText()).toBe(
            'See [x|c] and [y|aXb].',
        );
    });

    test('leaves chapters with unloaded text alone', () => {
        const a = chapter('a');
        const b = chapter('b', { text: null });
        const revised = withChapters(a, b).withRevisedChapter(
            a,
            a.withChapterID('z'),
        );
        expect(revised.getChapter('b')?.getText()).toBeNull();
    });
});

describe('refs and numbering', () => {
    test('withoutRefs strips edition and chapter refs', () => {
        const edition = withChapters(chapter('a', { ref: 'r1' }));
        expect(edition.getChapter('a')?.getRef()?.id).toBe('r1');
        const stripped = edition.withoutRefs();
        expect(stripped.getEditionRef()).toBeUndefined();
        expect(stripped.getChapter('a')?.getRef()).toBeUndefined();
        expect(stripped.getChapter('a')?.getText()).toBe('Text of a.');
        expect(edition.getEditionRef()).toBe(editionRef);
    });

    test('withIncrementedEditionNumber', () => {
        const edition = makeEdition();
        expect(edition.withIncrementedEditionNumber().getEditionNumber()).toBe(
            2,
        );
        expect(edition.getEditionNumber()).toBe(1);
    });

    test('edition labels use the right ordinal suffix', () => {
        const label = (n: number) => {
            let e = makeEdition();
            for (let i = 1; i < n; i++) e = e.withIncrementedEditionNumber();
            return e.getEditionLabel();
        };
        expect(
            [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(label),
        ).toEqual([
            '1st',
            '2nd',
            '3rd',
            '4th',
            '11th',
            '12th',
            '13th',
            '21st',
            '22nd',
            '23rd',
            '101st',
            '111th',
        ]);
    });
});

describe('leases', () => {
    test('withLock, hasLease, getLeasee, isLeased', () => {
        const edition = makeEdition();
        expect(edition.isLeased('ch')).toBe(false);
        const locked = edition.withLock('u1', 'ch', true);
        expect(locked.getLeasee('ch')).toBe('u1');
        expect(locked.hasLease('u1', 'ch')).toBe(true);
        expect(locked.hasLease('u2', 'ch')).toBe(false);
        expect(locked.isLeased('ch')).toBe(true);
        // Doesn't mutate.
        expect(edition.isLeased('ch')).toBe(false);
        const unlocked = locked.withLock('u1', 'ch', false);
        expect(unlocked.isLeased('ch')).toBe(false);
        expect(unlocked.getLeasee('ch')).toBeUndefined();
        expect(locked.isLeased('ch')).toBe(true);
    });
});

describe('getInfo', () => {
    test('summarizes the edition with deduplicated chapter uids', () => {
        const edition = withChapters(
            chapter('a', { uids: ['x', 'y'] }),
            chapter('b', { uids: ['y', 'z'] }),
        ).withEditors(['e']);
        const info = edition.getInfo();
        expect(info).toEqual({
            ref: editionRef,
            summary: '',
            number: 1,
            published: null,
            editionuids: ['e'],
            chapteruids: ['x', 'y', 'z'],
        });
    });

    test('is undefined without a ref', () => {
        expect(makeEdition().withRef(undefined).getInfo()).toBeUndefined();
    });
});

describe('navigation', () => {
    const edition = withChapters(
        chapter('a'),
        chapter('b', { forthcoming: true }),
        chapter('c'),
    );

    test('getNextChapterID skips forthcoming chapters unless editable', () => {
        expect(edition.getNextChapterID('a', false)).toBe('c');
        expect(edition.getNextChapterID('a', true)).toBe('b');
        expect(edition.getNextChapterID('c', false)).toBe('index');
        expect(edition.getNextChapterID('nope', false)).toBeNull();
    });

    test('getNextChapterID walks the back matter', () => {
        expect(edition.getNextChapterID('cover', false)).toBe('a');
        expect(edition.getNextChapterID('references', false)).toBe('index');
        expect(edition.getNextChapterID('glossary', false)).toBe('index');
        expect(edition.getNextChapterID('index', false)).toBe('search');
        expect(edition.getNextChapterID('search', false)).toBe('media');
        expect(edition.getNextChapterID('media', false)).toBe('cover');
        const withGlossary = edition.withDefinition('t', 'T', 'D', []);
        expect(withGlossary.getNextChapterID('references', false)).toBe(
            'glossary',
        );
        expect(withGlossary.getNextChapterID('c', false)).toBe('glossary');
        const withRefs = edition.withNewReferences([new Reference('r')]);
        expect(withRefs.getNextChapterID('c', false)).toBe('references');
    });

    test('getPreviousChapterID', () => {
        expect(edition.getPreviousChapterID('c', false)).toBe('a');
        expect(edition.getPreviousChapterID('c', true)).toBe('b');
        expect(edition.getPreviousChapterID('a', false)).toBe('cover');
        expect(edition.getPreviousChapterID('nope', false)).toBeNull();
        expect(edition.getPreviousChapterID('references', false)).toBe('c');
        expect(edition.getPreviousChapterID('glossary', false)).toBe('c');
        expect(edition.getPreviousChapterID('index', false)).toBe('c');
        expect(edition.getPreviousChapterID('search', false)).toBe('index');
        expect(edition.getPreviousChapterID('media', false)).toBe('search');
        const withRefs = edition.withNewReferences([new Reference('r')]);
        expect(withRefs.getPreviousChapterID('index', false)).toBe(
            'references',
        );
        expect(withRefs.getPreviousChapterID('glossary', false)).toBe(
            'references',
        );
    });

    test('getChapterNumber counts only numbered chapters', () => {
        const numbered = withChapters(
            chapter('pre', { numbered: false }),
            chapter('a'),
            chapter('mid', { numbered: false }),
            chapter('b'),
        );
        expect(numbered.getChapterNumber('a')).toBe(1);
        expect(numbered.getChapterNumber('b')).toBe(2);
        expect(numbered.getChapterNumber('pre')).toBeUndefined();
        expect(numbered.getChapterNumber('mid')).toBeUndefined();
        expect(numbered.getChapterNumber('nope')).toBeUndefined();
    });
});

describe('misc', () => {
    test('getFootnoteSymbol', () => {
        const edition = makeEdition();
        expect(edition.getFootnoteSymbol(0)).toBe('a');
        expect(edition.getFootnoteSymbol(25)).toBe('z');
        expect(edition.getFootnoteSymbol(26)).toBe('aa');
        expect(edition.getFootnoteSymbol(27)).toBe('ab');
        expect(edition.getFootnoteSymbol(52)).toBe('ba');
    });

    test('getBookReadingTime sums chapters, ignoring forthcoming ones', () => {
        const words = (n: number) => Array(n).fill('word').join(' ');
        const edition = withChapters(
            chapter('a', { text: words(300) }),
            chapter('b', { text: words(150) }),
            chapter('c', { text: words(3000), forthcoming: true }),
            chapter('d', { text: null }),
        );
        expect(edition.getBookReadingTime()).toBe(3);
    });

    test('getHeader falls back to defaults', () => {
        const edition = makeEdition();
        expect(edition.getHeader('references')).toBe('References');
        expect(
            edition.withHeader('references', 'Cited').getHeader('references'),
        ).toBe('Cited');
    });
});

test('the book index handles words named like built-in object properties', () => {
    const { makeEdition } = fixtures;
    const edition = makeEdition();
    const chapter = edition.getChapter('chapter1')!;
    const revised = edition.withRevisedChapter(
        chapter,
        chapter.withText('A constructor’s toString, and a constructor.'),
    );
    const index = revised.getBookIndex();
    // Look up by variable: TypeScript, like JavaScript, thinks
    // index.constructor is Object's.
    const chaptersWith = (word: string) => [...index[word]];
    expect(chaptersWith('constructor')).toEqual(['chapter1']);
    expect(chaptersWith('tostring')).toEqual(['chapter1']);
});
