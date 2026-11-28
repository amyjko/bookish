import { describe, test, expect } from 'vitest';
import Parser from './Parser';
import ChapterNode from './ChapterNode';
import FormatNode from './FormatNode';
import TextNode from './TextNode';
import ParagraphNode from './ParagraphNode';
import ListNode from './ListNode';
import TableNode from './TableNode';
import RuleNode from './RuleNode';
import LineBreakNode from './LineBreakNode';
import FootnoteNode from './FootnoteNode';
import CodeNode from './CodeNode';
import BlocksNode from './BlocksNode';
import { LINE_BREAK } from './Symbols';

function text(root: ChapterNode | FormatNode, content: string) {
    const node = root.getTextNodes().find((t) => t.getText() === content);
    if (node === undefined) throw new Error(`No text node "${content}"`);
    return node;
}

describe('BlocksNode', () => {
    const one = new ParagraphNode(0, new FormatNode('', [new TextNode('one')]));
    const two = new ParagraphNode(0, new FormatNode('', [new TextNode('two')]));
    const blocks = new ChapterNode([one, two]);

    test('withBlockInsertedBefore and After', () => {
        expect(
            blocks.withBlockInsertedBefore(one, new RuleNode())?.toBookdown(),
        ).toBe('-\n\none\n\ntwo');
        expect(
            blocks.withBlockInsertedAfter(one, new RuleNode())?.toBookdown(),
        ).toBe('one\n\n-\n\ntwo');
        expect(
            blocks.withBlockInsertedAfter(two, new RuleNode())?.toBookdown(),
        ).toBe('one\n\ntwo\n\n-');
        expect(
            blocks.withBlockInsertedAfter(new RuleNode(), new RuleNode()),
        ).toBeUndefined();
        expect(blocks.toBookdown()).toBe('one\n\ntwo');
    });

    test('getBlocksInRange', () => {
        const chapter = Parser.parseChapter(
            undefined,
            'one\n\n* a\n* b\n\nthree\n\nfour',
        );
        const range = {
            start: { node: text(chapter, 'one'), index: 1 },
            end: { node: text(chapter, 'three'), index: 1 },
        };
        const inRange = chapter.getBlocksInRange(range);
        expect(inRange?.map((b) => b.getType())).toEqual([
            'paragraph',
            'list',
            'paragraph',
        ]);
        const single = chapter.getBlocksInRange({
            start: range.end,
            end: range.end,
        });
        expect(single?.map((b) => b.toBookdown())).toEqual(['three']);
    });

    test('withNodeInserted merges a pasted paragraph at the caret', () => {
        const chapter = Parser.parseChapter(undefined, 'Hello world');
        const hello = text(chapter, 'Hello world');
        const edit = chapter.withNodeInserted(
            { node: hello, index: 6 },
            Parser.parseChapter(undefined, 'there '),
        );
        expect(edit?.root.toBookdown()).toBe('Hello there world');
    });

    test('withNodeInserted splits around pasted paragraphs', () => {
        const chapter = Parser.parseChapter(undefined, 'Hello world');
        const hello = text(chapter, 'Hello world');
        const edit = chapter.withNodeInserted(
            { node: hello, index: 6 },
            Parser.parseChapter(undefined, 'big\n\nwide '),
        );
        expect(edit?.root.toBookdown()).toBe('Hello big\n\nwide world');
        // The caret is at the end of what was pasted.
        if (edit === undefined) return;
        const caret = edit.range.start;
        expect(caret.node).toBeInstanceOf(TextNode);
        expect(
            (caret.node as TextNode).getText().substring(0, caret.index),
        ).toBe('wide ');
    });

    test('withNodeInserted inserts non-paragraph blocks after the anchor', () => {
        const chapter = Parser.parseChapter(undefined, 'one\n\ntwo');
        const edit = chapter.withNodeInserted(
            { node: text(chapter, 'one'), index: 3 },
            new RuleNode(),
        );
        expect(edit?.root.toBookdown()).toBe('one\n\n-\n\n\n\ntwo');
        // There's nowhere for a caret in a rule, so an empty paragraph follows it.
        expect(edit?.range.start.node).toBeInstanceOf(TextNode);
    });

    test('withNodeInserted rejects nodes that are not blocks', () => {
        const chapter = Parser.parseChapter(undefined, 'one');
        expect(
            chapter.withNodeInserted(
                { node: text(chapter, 'one'), index: 0 },
                new TextNode('x'),
            ),
        ).toBeUndefined();
        expect(
            chapter.withNodeInserted(
                { node: new TextNode('elsewhere'), index: 0 },
                new RuleNode(),
            ),
        ).toBeUndefined();
    });
});

describe('FormatNode', () => {
    test('withNodeInserted inserts text and places the caret after it', () => {
        const hi = new TextNode('Hi there');
        const format = new FormatNode('', [hi]);
        const edit = format.withNodeInserted(
            { node: hi, index: 2 },
            new TextNode(','),
        );
        expect(edit?.root.toBookdown()).toBe('Hi, there');
        expect((edit?.range.start.node as TextNode).getText()).toBe(',');
        expect(edit?.range.start.index).toBe(1);
    });

    test('withNodeInserted inserts a line break and places the caret after it', () => {
        const hi = new TextNode('Hi there');
        const format = new FormatNode('', [hi]);
        const edit = format.withNodeInserted(
            { node: hi, index: 2 },
            new LineBreakNode(),
        );
        expect(edit?.root.toBookdown()).toBe(`Hi${LINE_BREAK} there`);
        expect((edit?.range.start.node as TextNode).getText()).toBe(' there');
        expect(edit?.range.start.index).toBe(0);
    });

    test('withNodeInserted rejects blocks and foreign carets', () => {
        const hi = new TextNode('Hi');
        const format = new FormatNode('', [hi]);
        expect(
            format.withNodeInserted({ node: hi, index: 0 }, new RuleNode()),
        ).toBeUndefined();
        expect(
            format.withNodeInserted(
                { node: new TextNode(), index: 0 },
                new TextNode('x'),
            ),
        ).toBeUndefined();
    });

    test('withContentAt keeps content before or after a caret', () => {
        const format = Parser.parseFormat(undefined, 'one *two* three');
        const two = text(format, 'two');
        expect(
            format.withContentAt({ node: two, index: 1 }, true)?.toBookdown(),
        ).toBe('one *t*');
        expect(
            format.withContentAt({ node: two, index: 1 }, false)?.toBookdown(),
        ).toBe('*wo* three');
    });

    test('getSelectedText across nodes', () => {
        const format = Parser.parseFormat(undefined, 'one *two* three');
        const one = text(format, 'one ');
        const three = text(format, ' three');
        const forward = {
            start: { node: one, index: 1 },
            end: { node: three, index: 3 },
        };
        expect(format.getSelectedText(forward)).toBe('ne two th');
        expect(
            format.getSelectedText({ start: forward.end, end: forward.start }),
        ).toBe('ne two th');
        expect(
            format.getSelectedText({
                start: { node: one, index: 1 },
                end: { node: one, index: 3 },
            }),
        ).toBe('ne');
    });

    test('getFormats lists enclosing formats, innermost first', () => {
        const chapter = Parser.parseChapter(undefined, 'a *b _c_ d* e');
        const c = text(chapter, 'c');
        const italic = c.getFormat(chapter);
        expect(italic?.getFormats(chapter)).toEqual(['_', '*']);
    });
});

describe('ListNode', () => {
    const chapter = Parser.parseChapter(undefined, '* one\n* two\n** sub');
    const list = chapter.getBlocks()[0] as ListNode;

    test('getItemContaining', () => {
        expect(
            list.getItemContaining({ node: text(chapter, 'one'), index: 0 }),
        ).toBe(0);
        expect(
            list.getItemContaining({ node: text(chapter, 'two'), index: 0 }),
        ).toBe(1);
        // A sublist counts as one item.
        expect(
            list.getItemContaining({ node: text(chapter, 'sub'), index: 0 }),
        ).toBe(2);
        expect(
            list.getItemContaining({ node: new TextNode(), index: 0 }),
        ).toBeUndefined();
    });

    test('withoutItem', () => {
        const first = list.getItem(0) as FormatNode;
        expect(list.withoutItem(first)?.toBookdown()).toBe('* two\n** sub');
        expect(list.withoutItem(new FormatNode('', []))).toBeUndefined();
        expect(list.toBookdown()).toBe('* one\n* two\n** sub');
    });
});

describe('TableNode', () => {
    const chapter = Parser.parseChapter(undefined, ',a|b\n,c|d\ncaption');
    const table = chapter.getBlocks()[0] as TableNode;
    const [[a, b], [c, d]] = table.getRows();

    test('locate', () => {
        expect(table.locate(a)).toEqual({ row: 0, column: 0 });
        expect(table.locate(d)).toEqual({ row: 1, column: 1 });
        expect(table.locate(table.getCaption())).toBeUndefined();
    });

    test('getNextCell walks rows in both directions', () => {
        expect(table.getNextCell(a)).toBe(b);
        expect(table.getNextCell(b)).toBe(c);
        expect(table.getNextCell(d)).toBeUndefined();
        expect(table.getNextCell(c, -1)).toBe(b);
        expect(table.getNextCell(a, -1)).toBeUndefined();
    });

    test('toHTML closes every row', () => {
        expect(table.toHTML()).toBe(
            '<table><tbody><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></tbody></table><center>caption</center>',
        );
    });
});

describe('ParagraphNode.withLevel', () => {
    test('changes the level and keeps the content', () => {
        const paragraph = Parser.parseChapter(
            undefined,
            'Some _text_',
        ).getBlocks()[0] as ParagraphNode;
        expect(paragraph.withLevel(2).toBookdown()).toBe('## Some _text_');
        expect(paragraph.withLevel(2).withLevel(0).toBookdown()).toBe(
            'Some _text_',
        );
        expect(paragraph.getLevel()).toBe(0);
    });
});

describe('Bookdown round trips', () => {
    // Text typed into the editor must come back as the same text after saving and reloading.
    const literal = [
        'back\\slash',
        'under_score',
        'star*s',
        'tick`s',
        '<angle>',
        'caret^',
        '{brace}',
        'tilde~',
        'a %percent',
        '[bracket]',
        'at@sign',
        'label:like',
        'label:Like',
        '%at start',
        `line${LINE_BREAK}break`,
    ];
    for (const content of literal) {
        test(`text "${content}"`, () => {
            const bookdown = new TextNode(content).toBookdown();
            const format = Parser.parseFormat(undefined, bookdown);
            expect(format.toText()).toBe(content);
            expect(
                format.getSegments().every((s) => s instanceof TextNode),
            ).toBe(true);
        });
    }

    // Text at the start of a paragraph mustn't turn into other blocks.
    const leaders = [
        '# not a header',
        '- not a rule',
        '* not a bullet',
        '1. not a number',
        '| not an embed',
        ', not a table',
        '%not a comment',
        '`',
    ];
    for (const content of leaders) {
        test(`paragraph "${content}"`, () => {
            const chapter = new ChapterNode([
                new ParagraphNode(
                    0,
                    new FormatNode('', [new TextNode(content)]),
                ),
            ]);
            const reparsed = Parser.parseChapter(
                undefined,
                chapter.toBookdown(),
            );
            expect(reparsed.getBlocks().length).toBe(1);
            expect(reparsed.getBlocks()[0]).toBeInstanceOf(ParagraphNode);
            expect(reparsed.toText()).toBe(content);
        });
    }
});

describe('TextNode words', () => {
    const chapter = Parser.parseChapter(undefined, 'one two, three\n\nfour');
    const first = text(chapter, 'one two, three');
    const four = text(chapter, 'four');

    test('nextWord moves to the end of the next word', () => {
        expect(first.nextWord(chapter, 0)).toEqual({ node: first, index: 3 });
        expect(first.nextWord(chapter, 3)).toEqual({ node: first, index: 7 });
        expect(first.nextWord(chapter, 7)).toEqual({ node: first, index: 14 });
    });

    test('nextWord at the end of a paragraph moves to the next one', () => {
        expect(first.nextWord(chapter, 14)).toEqual({ node: four, index: 0 });
        expect(four.nextWord(chapter, 4)).toEqual({ node: four, index: 4 });
    });

    test('previousWord moves to the start of the previous word', () => {
        expect(first.previousWord(chapter, 14)).toEqual({
            node: first,
            index: 9,
        });
        expect(first.previousWord(chapter, 9)).toEqual({
            node: first,
            index: 4,
        });
        expect(first.previousWord(chapter, 4)).toEqual({
            node: first,
            index: 0,
        });
    });

    test('previousWord at the start of a paragraph moves to the previous one', () => {
        expect(four.previousWord(chapter, 0)).toEqual({
            node: first,
            index: 14,
        });
        expect(first.previousWord(chapter, 0)).toEqual({
            node: first,
            index: 0,
        });
    });
});

describe('footnotes and code', () => {
    test('footnotes round trip', () => {
        const chapter = Parser.parseChapter(undefined, 'Text{A _note_}.');
        expect(chapter.toBookdown()).toBe('Text{A _note_}.');
        expect(chapter.getNodes().some((n) => n instanceof FootnoteNode)).toBe(
            true,
        );
    });

    test('code blocks keep backticks', () => {
        const code = new CodeNode(new TextNode('a `b` c'), 'js', '|');
        const reparsed = Parser.parseChapter(undefined, code.toBookdown());
        const block = reparsed.getBlocks()[0];
        expect(block).toBeInstanceOf(CodeNode);
        expect((block as CodeNode).getCodeNode().getText()).toBe('a `b` c');
    });

    test('BlocksNode is the base of chapters', () => {
        expect(Parser.parseChapter(undefined, 'x')).toBeInstanceOf(BlocksNode);
    });
});

describe('FormatNode.toText', () => {
    test('joins segments without adding spaces', () => {
        expect(Parser.parseFormat(undefined, 'un*believ*able').toText()).toBe(
            'unbelievable',
        );
        expect(Parser.parseFormat(undefined, 'a\\_b').toText()).toBe('a_b');
    });

    test('sets footnotes apart and skips empty atoms', () => {
        expect(Parser.parseFormat(undefined, 'word{note}.').toText()).toBe(
            'word note .',
        );
        expect(Parser.parseFormat(undefined, 'a<ref>b').toText()).toBe('ab');
    });

    test('a percent after a space in an adjacent text node stays text', () => {
        const format = new FormatNode('', [
            new TextNode('a '),
            new TextNode('%b'),
        ]);
        expect(
            Parser.parseFormat(undefined, format.toBookdown()).toText(),
        ).toBe('a %b');
    });
});
