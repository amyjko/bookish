import { test, expect } from 'vitest';

import Parser from './Parser';
import ParagraphNode from './ParagraphNode';
import FormatNode from './FormatNode';
import TextNode from './TextNode';
import CommentNode from './CommentNode';

test('Empty chapter', () => {
    expect(Parser.parseChapter(undefined, '').toBookdown()).toBe('');
});

test('Single paragraph', () => {
    expect(Parser.parseChapter(undefined, 'hello').toBookdown()).toBe('hello');
});

test('Peek', () => {
    const p = new Parser(undefined, '# hello');
    expect(p.peek()).toBe('#');
    expect(p.read()).toBe('#');
    expect(p.peek()).toBe(' ');
});

test('More', () => {
    const p = new Parser(undefined, '#');
    expect(p.more()).toBe(true);

    const p2 = new Parser(undefined, '');
    expect(p2.more()).toBe(false);
});

test('Whitespace', () => {
    const p = new Parser(undefined, '    Hi');
    p.readWhitespace();
    expect(p.peek()).toBe('H');
});

test('a paragraph that starts with a comment keeps the text after it', () => {
    // A line starting with % is a whole-line comment, so a paragraph the
    // editor builds with a comment first must not save as one. (It also hit
    // restOfLine() returning nothing on the last line past its first
    // character.)
    const paragraph = new ParagraphNode(
        0,
        new FormatNode('', [
            new CommentNode(new FormatNode('', [new TextNode('note')])),
            new TextNode(' hello'),
        ]),
    );
    for (const before of ['', 'One.\n\n']) {
        const saved = before + paragraph.toBookdown();
        const once = Parser.parseChapter(undefined, saved);
        expect(once.toText()).toContain('hello');
        expect(once.getNodes().some((n) => n instanceof CommentNode)).toBe(
            true,
        );
        const twice = Parser.parseChapter(undefined, once.toBookdown());
        expect(twice.toBookdown()).toBe(once.toBookdown());
    }
});

test('the rest of the last line is read in full', () => {
    const parser = new Parser(undefined, 'ab\ncd');
    parser.read();
    expect(parser.restOfLine()).toBe('b');
    parser.read();
    parser.read();
    parser.read();
    expect(parser.restOfLine()).toBe('d');
});
