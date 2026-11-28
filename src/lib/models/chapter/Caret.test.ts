import { describe, test, expect } from 'vitest';
import Parser from './Parser';
import TextNode from './TextNode';
import AtomNode from './AtomNode';
import LineBreakNode from './LineBreakNode';
import FootnoteNode from './FootnoteNode';
import {
    caretToIndex,
    indexToCaret,
    caretRangeToIndexRange,
    indexRangeToCaretRange,
    getNavigableNodes,
} from './Caret';
import type Caret from './Caret';

const chapter = Parser.parseChapter(
    undefined,
    'First *bold* and _italic_ text.\n\nA footnote{inside _it_} here.\n\n* one\n* two\n\nLine↩break',
);

function allCarets(): Caret[] {
    const carets: Caret[] = [];
    for (const node of chapter.getNodes()) {
        if (node instanceof TextNode)
            for (let i = 0; i <= node.getLength(); i++)
                carets.push({ node, index: i });
        else if (node instanceof AtomNode) carets.push({ node, index: 0 });
    }
    return carets;
}

describe('getNavigableNodes', () => {
    test('includes text, atoms, and line breaks in document order', () => {
        const nodes = getNavigableNodes(chapter);
        expect(nodes.some((n) => n instanceof FootnoteNode)).toBe(true);
        expect(nodes.some((n) => n instanceof LineBreakNode)).toBe(true);
        expect(
            nodes.every(
                (n) =>
                    n instanceof TextNode ||
                    n instanceof AtomNode ||
                    n instanceof LineBreakNode,
            ),
        ).toBe(true);
        const text = nodes
            .filter((n): n is TextNode => n instanceof TextNode)
            .map((n) => n.getText())
            .join('');
        expect(text.startsWith('First bold and italic text.')).toBe(true);
    });
});

describe('caretToIndex and indexToCaret', () => {
    test('every caret maps to an index that maps back to the same index', () => {
        for (const caret of allCarets()) {
            const index = caretToIndex(chapter, caret);
            expect(index).toBeDefined();
            if (index === undefined) continue;
            const back = indexToCaret(chapter, index);
            expect(back).toBeDefined();
            if (back === undefined) continue;
            expect(caretToIndex(chapter, back)).toBe(index);
        }
    });

    test('indexes increase through the document', () => {
        const indexes = allCarets()
            .filter((c) => c.node instanceof TextNode)
            .filter(
                (c) =>
                    c.node.getClosestParentOfType(chapter, FootnoteNode) ===
                    undefined,
            )
            .map((c) => caretToIndex(chapter, c) as number);
        for (let i = 1; i < indexes.length; i++)
            expect(indexes[i]).toBeGreaterThanOrEqual(indexes[i - 1]);
    });

    test('the first caret is index 0', () => {
        const first = chapter.getFirstCaret();
        expect(first).toBeDefined();
        if (first) expect(caretToIndex(chapter, first)).toBe(0);
        expect(indexToCaret(chapter, 0)?.node).toBe(first?.node);
    });

    test('a caret in another tree has no index', () => {
        expect(
            caretToIndex(chapter, { node: new TextNode('x'), index: 0 }),
        ).toBeUndefined();
    });

    test('an index past the end has no caret', () => {
        expect(indexToCaret(chapter, 100000)).toBeUndefined();
    });

    test('indexes survive reparsing the same bookdown', () => {
        const reparsed = Parser.parseChapter(undefined, chapter.toBookdown());
        for (const caret of allCarets()) {
            const index = caretToIndex(chapter, caret);
            if (index === undefined) continue;
            const there = indexToCaret(reparsed, index);
            expect(there).toBeDefined();
            if (there === undefined) continue;
            expect(caretToIndex(reparsed, there)).toBe(index);
        }
    });
});

describe('range conversions', () => {
    test('round trip a range', () => {
        const texts = chapter.getTextNodes();
        const range = {
            start: { node: texts[0], index: 2 },
            end: { node: texts[texts.length - 1], index: 3 },
        };
        const indexes = caretRangeToIndexRange(chapter, range);
        expect(indexes).toBeDefined();
        if (indexes === undefined) return;
        expect(indexes.end).toBeGreaterThan(indexes.start);
        const back = indexRangeToCaretRange(chapter, indexes);
        expect(back?.start).toEqual(range.start);
        expect(back?.end).toEqual(range.end);
    });

    test('fails when either end is not in the tree', () => {
        const texts = chapter.getTextNodes();
        expect(
            caretRangeToIndexRange(chapter, {
                start: { node: texts[0], index: 0 },
                end: { node: new TextNode(), index: 0 },
            }),
        ).toBeUndefined();
        expect(
            indexRangeToCaretRange(chapter, { start: 0, end: 100000 }),
        ).toBeUndefined();
    });
});

describe('paragraph boundaries', () => {
    test('the end of one paragraph and the start of the next have different indexes', () => {
        const two = Parser.parseChapter(undefined, 'one\n\ntwo');
        const [one, second] = two.getTextNodes();
        expect(caretToIndex(two, { node: one, index: 3 })).toBe(3);
        expect(caretToIndex(two, { node: second, index: 0 })).toBe(4);
        expect(indexToCaret(two, 4)).toEqual({ node: second, index: 0 });
    });

    test('footnote text is counted once, inside its paragraph', () => {
        const chapter = Parser.parseChapter(undefined, 'a{bc}d\n\ne');
        const e = chapter.getTextNodes().find((t) => t.getText() === 'e');
        expect(e).toBeDefined();
        if (e === undefined) return;
        // a (1), footnote text (2), the footnote atom (1), d (1), then one for the paragraph boundary.
        expect(caretToIndex(chapter, { node: e, index: 0 })).toBe(6);
    });
});
