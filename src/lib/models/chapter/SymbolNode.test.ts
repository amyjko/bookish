import { describe, expect, test } from 'vitest';
import Parser from './Parser';
import Edition from '../book/Edition';
import SymbolNode from './SymbolNode';
import TextNode from './TextNode';
import { serializeChapter } from '../../epub/xhtml';

/** An edition with the given symbols and nothing else of note. */
function makeEdition(symbols: Record<string, string>) {
    return Edition.fromJSON(undefined, {
        title: 'Test',
        authors: [],
        number: 1,
        summary: '',
        published: null,
        images: {},
        description: '',
        chapters: [],
        license: '',
        acknowledgements: '',
        tags: [],
        sources: {},
        references: {},
        symbols,
        glossary: {},
        theme: null,
        uids: [],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
}

const edition = makeEdition({
    press: 'the *Bookish* press',
    'c++': 'C plus plus',
    'a.b': 'dotted',
    foo: 'Foo',
    foobar: 'Foobar',
    money: 'costs $1 and $&',
    outer: 'an @inner thing',
    inner: 'inner',
    loop: 'a @loop forever',
    shadowed: 'from the edition',
});

function symbols(text: string, book: Edition | undefined = edition) {
    return Parser.parseChapter(book, text)
        .getNodes()
        .filter((n): n is SymbolNode => n instanceof SymbolNode);
}

describe('symbols are saved as written', () => {
    test.each([
        ['chapter symbol', '@name: Amy\n\nHi, I am @name.'],
        ['chapter symbol at the start', '@name: Amy\n\n@name wrote this.'],
        ['several chapter symbols', '@a: A\n\n@b: B\n\n@a and @b, then @a.'],
        ['formatted chapter symbol', '@name: *Amy*\n\nI am @name.'],
        ['edition symbol', 'Published by @press.'],
        ['edition symbol at the start', '@press published this.'],
        ['edition symbol in formatting', '*Bold @press* and _@press_'],
        ['edition symbol in a footnote', 'A claim{By @press.}'],
        ['edition symbol in a list', '* @press\n* @foo'],
        ['edition symbol in a header', '# About @press'],
        ['escaped symbol', 'Email \\@press, not @press.'],
        ['unknown symbol', 'An @unknown symbol.'],
        ['unknown symbol at the start', '@unknown at the start.'],
        ['name with regex characters', 'Use @c++ and @a.b now.'],
        ['longest name wins', '@foobar and @foo.'],
        ['definition with replacement patterns', 'It @money.'],
        ['nested symbols', 'An @outer.'],
        ['self referential symbol', 'Go @loop.'],
        ['symbol before a colon at the start', '@foo\\: a paragraph'],
    ])('%s', (_, text) => {
        expect(Parser.parseChapter(edition, text).toBookdown()).toBe(text);
    });

    test('without an edition, edition symbols are kept by name', () => {
        const text = 'Published by @press.';
        expect(Parser.parseChapter(undefined, text).toBookdown()).toBe(text);
    });

    test('a save with a symbol is stable', () => {
        const text = '@name: Amy\n\nI am @name.';
        const once = Parser.parseChapter(edition, text).toBookdown();
        expect(Parser.parseChapter(edition, once).toBookdown()).toBe(text);
    });
});

describe('symbols are parsed by name', () => {
    test('chapter declarations', () => {
        const [symbol] = symbols('@name: Amy\n\nI am @name.');
        expect(symbol.getName()).toBe('name');
        expect(symbol.getDefinition()?.toText()).toBe('Amy');
    });

    test('at position 0, with no declarations', () => {
        const [symbol] = symbols('@press published this.');
        expect(symbol.getName()).toBe('press');
        expect(symbol.getDefinition()).toBeDefined();
    });

    test('chapter declarations shadow edition symbols', () => {
        const [symbol] = symbols('@shadowed: from the chapter\n\n@shadowed');
        expect(symbol.getDefinition()?.toText()).toBe('from the chapter');
    });

    test('escaped symbols are text', () => {
        expect(symbols('\\@press')).toHaveLength(0);
        expect(Parser.parseChapter(edition, '\\@press').toText()).toBe(
            '@press',
        );
    });

    test('names that are regex metacharacters', () => {
        expect(symbols('@c++ @a.b').map((s) => s.getName())).toEqual([
            'c++',
            'a.b',
        ]);
        // Without the escaping the old regex lacked, a.b matched a-b.
        expect(symbols('@a-b').map((s) => s.getName())).toEqual(['a']);
    });

    test('the longest matching name, ending at a word boundary', () => {
        expect(
            symbols('@foobar @foo @fooz').map((s) => [
                s.getName(),
                s.getDefinition()?.toText(),
            ]),
        ).toEqual([
            ['foobar', 'Foobar'],
            ['foo', 'Foo'],
            ['fooz', undefined],
        ]);
    });

    test('a lone @ is text', () => {
        const chapter = Parser.parseChapter(edition, 'email me @ home');
        expect(symbols('email me @ home')).toHaveLength(0);
        expect(chapter.toBookdown()).toBe('email me \\@ home');
        expect(chapter.toText()).toContain('@');
    });

    test('a symbol is an atom with no children, so the caret skips over it', () => {
        const [symbol] = symbols('@press');
        expect(symbol.getChildren()).toEqual([]);
        expect(symbol.getCaretPositionCount()).toBe(1);
        expect(symbol.getDefaultCaret()).toEqual({ node: symbol, index: 0 });
        // Its definition's text isn't part of the chapter's text nodes.
        const chapter = Parser.parseChapter(edition, '@press');
        expect(
            chapter
                .getTextNodes()
                .map((t: TextNode) => t.getText())
                .join(''),
        ).not.toContain('press');
    });

    test('copies keep the definition', () => {
        const [symbol] = symbols('@press');
        expect(symbol.copy().getDefinition()?.toText()).toBe(
            symbol.getDefinition()?.toText(),
        );
    });
});

describe('symbols expand when rendered', () => {
    test('toText expands chapter and edition symbols', () => {
        const chapter = Parser.parseChapter(
            edition,
            '@name: Amy\n\n@name of @press.',
        );
        expect(chapter.toText()).toContain('Amy');
        expect(chapter.toText()).toContain('Bookish');
        expect(chapter.toText()).not.toContain('@');
    });

    test('toHTML renders the definition’s formatting', () => {
        expect(Parser.parseChapter(edition, '@press').toHTML()).toContain(
            '<strong>Bookish</strong>',
        );
    });

    test('replacement patterns in definitions are literal', () => {
        expect(Parser.parseChapter(edition, '@money').toText()).toContain(
            'costs $1 and $&',
        );
    });

    test('nested symbols expand', () => {
        expect(Parser.parseChapter(edition, '@outer').toText()).toContain(
            'inner',
        );
        expect(Parser.parseChapter(edition, '@outer').toText()).not.toContain(
            '@',
        );
    });

    test('self referential symbols stop expanding', () => {
        expect(Parser.parseChapter(edition, '@loop').toText()).toContain(
            '@loop',
        );
    });

    test('unknown symbols render as written', () => {
        const chapter = Parser.parseChapter(edition, '@unknown');
        expect(chapter.toText().trim()).toBe('@unknown');
        expect(chapter.toHTML()).toContain('@unknown');
    });

    test('inline content, like authors, expands edition symbols', () => {
        expect(Parser.parseFormat(edition, 'By @press').toText()).toContain(
            'Bookish',
        );
        expect(Parser.parseFormat(edition, 'By @press').toBookdown()).toBe(
            'By @press',
        );
    });

    test('the EPUB serializer expands symbols', () => {
        const { body } = serializeChapter(
            Parser.parseChapter(edition, '@name: Amy\n\n@name of @press, @x.'),
            { edition, images: new Map(), chapters: new Set() },
        );
        expect(body).toContain('Amy');
        expect(body).toContain('<strong>Bookish</strong>');
        expect(body).toContain('@x');
        expect(body).not.toContain('@name');
    });
});
