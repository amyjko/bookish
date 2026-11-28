import { describe, expect, test } from 'vitest';
import Parser from './Parser';
import Edition from '../book/Edition';
import SymbolNode from './SymbolNode';
import SymbolBlockNode from './SymbolBlockNode';
import TableNode from './TableNode';
import ParagraphNode from './ParagraphNode';
import type ChapterNode from './ChapterNode';
import { serializeChapter } from '../../epub/xhtml';

/**
 * Books use symbols as block macros. Before symbols were parsed, they were
 * expanded into the text, so a symbol alone on a line could be a header, and
 * consecutive lines starting with symbols, perhaps followed by more cells, the
 * rows of one table. Critically Conscious Computing's standards tables are
 * built this way.
 */

const edition = Edition.fromJSON(undefined, {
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
    symbols: {
        standardsHeader: '# Relevant learning standards',
        blurb: 'These are the [standards|https://example.com].',
        tableHeader: ',*Standard*| Description',
        rowOne: ',1a| Apply *practices*.',
        rowTwo: ',1b| Reflect.',
        chapterLink: '[Design|design]',
        word: 'Word',
    },
    glossary: {},
    theme: null,
    uids: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any);

const text =
    'Intro.\n\n@standardsHeader\n@blurb\n\n@tableHeader| Chapters\n@rowOne| @chapterLink\n@rowTwo\n\nAfter.';

function parse(markup = text) {
    return Parser.parseChapter(edition, markup);
}

function symbolBlocks(chapter: ChapterNode) {
    return chapter
        .getBlocks()
        .filter((b): b is SymbolBlockNode => b instanceof SymbolBlockNode);
}

describe('symbols whose definitions are blocks', () => {
    test('round trip as written', () => {
        expect(parse().toBookdown()).toBe(text);
        expect(parse(parse().toBookdown()).toBookdown()).toBe(text);
    });

    test('parse into a header and a table', () => {
        const [header, table] = symbolBlocks(parse());
        expect(header.getLines()).toEqual(['@standardsHeader', '@blurb']);
        const [heading, paragraph] = header.getBlocks();
        expect(heading).toBeInstanceOf(ParagraphNode);
        expect((heading as ParagraphNode).getLevel()).toBe(1);
        expect(paragraph.toText()).toContain('standards');

        expect(table.getBlocks()).toHaveLength(1);
        const node = table.getBlocks()[0] as TableNode;
        expect(node).toBeInstanceOf(TableNode);
        expect(node.getRows().map((row) => row.length)).toEqual([3, 3, 2]);
    });

    test('render as a header and a table', () => {
        const html = parse().toHTML();
        expect(html).toContain('<h1>Relevant learning standards</h1>');
        expect(html).toContain('<table>');
        expect(html).toContain('<td><strong>Standard</strong></td>');
        expect(html).toContain('<td>Chapters</td>');
        expect(html).toContain('<a href="design">Design</a>');
        expect(html).not.toContain('@');
        expect(html).not.toContain(',1a');
        expect(parse().toText()).toContain('Relevant learning standards');
    });

    test('render in the EPUB', () => {
        const { body } = serializeChapter(parse(), {
            edition,
            images: new Map(),
            chapters: new Set(['design']),
        });
        expect(body).toContain('Relevant learning standards</h2>');
        expect(body).toContain('<table');
        expect(body).not.toContain('@rowOne');
    });

    test('their headers are the chapter’s headers', () => {
        expect(
            parse()
                .getHeaders()
                .map((h) => h.toText()),
        ).toEqual(['Relevant learning standards']);
    });

    test('their blocks are not the chapter’s editable text', () => {
        const [header] = symbolBlocks(parse());
        expect(header.getChildren()).toEqual([]);
        expect(
            parse()
                .getTextNodes()
                .map((t) => t.getText())
                .join(''),
        ).not.toContain('Relevant');
    });

    test('blank lines after a table are read with it, as before', () => {
        const chapter = parse('@rowOne\n@rowTwo\n\n\nAfter.');
        expect(chapter.getBlocks()).toHaveLength(2);
        expect(chapter.toBookdown()).toBe('@rowOne\n@rowTwo\n\nAfter.');
    });

    test('symbols that make plain paragraphs stay inline', () => {
        const chapter = parse('@word\n\n@word and more');
        expect(symbolBlocks(chapter)).toHaveLength(0);
        expect(
            chapter.getNodes().filter((n) => n instanceof SymbolNode),
        ).toHaveLength(2);
        expect(chapter.toBookdown()).toBe('@word\n\n@word and more');
    });

    test('a line starting with an unknown symbol ends the run', () => {
        const chapter = parse('@rowOne\n@unknown\n@rowTwo');
        expect(symbolBlocks(chapter)).toHaveLength(2);
        expect(chapter.toBookdown()).toBe('@rowOne\n\n@unknown\n\n@rowTwo');
    });

    test('a symbol defined in terms of itself as a block terminates', () => {
        const loop = Edition.fromJSON(undefined, {
            ...edition.toObject(),
            symbols: { loop: '# Again @loop\n@loop' },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
        const chapter = Parser.parseChapter(loop, '@loop');
        expect(chapter.toBookdown()).toBe('@loop');
        expect(chapter.toHTML()).toContain('<h1>');
    });
});
