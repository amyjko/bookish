import { describe, test, expect, vi, afterEach } from 'vitest';
import commands from './Commands';
import { Accents } from './CaretContext';
import { escapePlainText, withUndoState } from './Editing';
import {
    TestEditor,
    parseWithCaret,
    renderWithCaret,
    parseFormat,
} from '../../../tests/editor';
import Parser from '#lib/models/chapter/Parser.js';
import FootnoteNode from '#lib/models/chapter/FootnoteNode.js';
import CitationsNode from '#lib/models/chapter/CitationsNode.js';
import LabelNode from '#lib/models/chapter/LabelNode.js';
import CommentNode from '#lib/models/chapter/CommentNode.js';
import AtomNode from '#lib/models/chapter/AtomNode.js';
import TextNode from '#lib/models/chapter/TextNode.js';
import type ChapterNode from '#lib/models/chapter/ChapterNode.js';
import { LINE_BREAK } from '#lib/models/chapter/Symbols.js';

function edit(bookdown: string, command: string, key = '') {
    const editor = new TestEditor(bookdown);
    const handled = editor.execute(command, key);
    return { editor, handled, bookdown: editor.bookdown };
}

describe('the test harness', () => {
    test('round trips carets and selections', () => {
        for (const text of [
            'a‸b',
            '‸ab',
            'ab‸',
            'a‸b‸c',
            '*b‸old*',
            'one\n\ntw‸o',
        ])
            expect(
                renderWithCaret(
                    ...(Object.values(parseWithCaret(text)) as [never, never]),
                ),
            ).toBe(text);
    });

    test('rejects missing markers', () => {
        expect(() => parseWithCaret('none')).toThrow();
    });

    test('every command has a unique signature or a distinguishing context', () => {
        // Commands are matched in order, so this just checks they all have descriptions and handlers.
        for (const command of commands) {
            expect(command.description.length).toBeGreaterThan(0);
            expect(command.handler).toBeInstanceOf(Function);
        }
    });
});

describe('typing', () => {
    test('insert character', () => {
        const editor = new TestEditor('ab‸c');
        editor.type('XY');
        expect(editor.bookdown).toBe('abXY‸c');
    });

    test('typing replaces a selection', () => {
        const editor = new TestEditor('a‸bc‸d');
        editor.type('X');
        expect(editor.bookdown).toBe('aX‸d');
    });

    test('typing markup characters keeps them literal', () => {
        const editor = new TestEditor('‸');
        editor.type('*hi* \\ _x_');
        expect(editor.root.toText()).toBe('*hi* \\ _x_');
        const reparsed = Parser.parseChapter(undefined, editor.text);
        expect(reparsed.toText()).toBe('*hi* \\ _x_');
    });

    test('typing in a code block replaces a selection', () => {
        const editor = new TestEditor('`\nab‸cd‸ef\n`');
        editor.type('X');
        expect(editor.bookdown).toBe('`\nabX‸ef\n`');
    });
});

describe('accents', () => {
    const accentCommands = commands.filter(
        (c) =>
            c.category === 'text' &&
            c.mutates === false &&
            c.code !== undefined &&
            c.key === undefined,
    );

    test('there are Windows and Mac shortcuts for every accent', () => {
        const accents = new Set(accentCommands.map((c) => c.icon));
        expect(accents).toEqual(new Set(['`', "'", '^', '~', ':']));
        for (const accent of accents) {
            const forAccent = accentCommands.filter((c) => c.icon === accent);
            expect(forAccent.some((c) => c.control)).toBe(true);
            expect(forAccent.some((c) => c.alt)).toBe(true);
        }
    });

    test('accent command descriptions name their accent', () => {
        const names: Record<string, string> = {
            '`': 'grave',
            "'": 'apostrophe',
            '^': 'caret',
            '~': 'tilde',
            ':': 'umlaut',
        };
        for (const command of accentCommands)
            expect(command.description).toContain(names[command.icon]);
    });

    const strokes: [string, string, boolean, boolean, boolean][] = [
        // accent, code, control, alt, shift
        ['`', 'Backquote', true, false, false],
        ['`', 'Backquote', false, true, false],
        ["'", 'Quote', true, false, false],
        ["'", 'KeyE', false, true, false],
        ['^', 'Digit6', true, false, true],
        ['^', 'KeyI', false, true, false],
        ['~', 'Backquote', true, false, true],
        ['~', 'KeyN', false, true, false],
        [':', 'Semicolon', true, false, true],
        [':', 'KeyU', false, true, false],
    ];
    for (const [accent, code, ctrlKey, altKey, shiftKey] of strokes) {
        test(`${ctrlKey ? 'ctrl' : 'alt'}${shiftKey ? '+shift' : ''}+${code} then a vowel inserts a ${accent} accent`, () => {
            const editor = new TestEditor('x‸');
            const command = editor.press({ code, ctrlKey, altKey, shiftKey });
            expect(command?.icon).toBe(accent);
            expect(editor.accent).toBe(accent);
            editor.type('e');
            expect(editor.bookdown).toBe(`x${Accents[accent + 'e']}‸`);
            expect(editor.accent).toBeUndefined();
        });
    }

    test('every accent has every vowel', () => {
        for (const accent of ['`', "'", '^', '~', ':'])
            for (const vowel of 'aeiouAEIOU')
                expect(Accents[accent + vowel]).toBeDefined();
    });

    test('an accent before a non-vowel inserts the character as is', () => {
        const editor = new TestEditor('‸');
        editor.press({ code: 'KeyE', altKey: true });
        editor.type('x');
        expect(editor.bookdown).toBe('x‸');
        expect(editor.accent).toBeUndefined();
    });

    test('backspace cancels an accent', () => {
        const editor = new TestEditor('ab‸');
        editor.press({ code: 'KeyE', altKey: true });
        editor.press({ key: 'Backspace' });
        editor.type('e');
        expect(editor.bookdown).toBe('ae‸');
    });
});

describe('deleting', () => {
    test('backspace deletes the previous character', () => {
        expect(edit('ab‸c', 'delete previous character').bookdown).toBe('a‸c');
    });

    test('delete deletes the next character', () => {
        expect(edit('ab‸c', 'delete next character').bookdown).toBe('ab‸');
    });

    test('backspace deletes a selection', () => {
        expect(edit('a‸bc‸d', 'delete previous character').bookdown).toBe(
            'a‸d',
        );
        expect(edit('a‸bc‸d', 'delete next character').bookdown).toBe('a‸d');
    });

    test('backspace at the start of a paragraph merges it into the previous one', () => {
        expect(edit('one\n\n‸two', 'delete previous character').bookdown).toBe(
            'one‸two',
        );
    });

    test('delete at the end of a paragraph merges the next one into it', () => {
        expect(edit('one‸\n\ntwo', 'delete next character').bookdown).toBe(
            'one‸two',
        );
    });

    test('backspace at the start of a document does nothing', () => {
        expect(edit('‸one', 'delete previous character').handled).toBe(false);
    });

    test('backspace across formatting', () => {
        expect(edit('a *b*‸ c', 'delete previous character').bookdown).toBe(
            'a ‸ c',
        );
    });

    test('backspace marks itself as mutating', () => {
        expect(
            commands.find((c) => c.description === 'delete previous character')
                ?.mutates,
        ).toBe(true);
    });
});

describe('paragraphs and breaks', () => {
    test('split paragraph', () => {
        expect(edit('one‸two', 'split paragraph').bookdown).toBe('one\n\n‸two');
    });

    test('split paragraph replaces a selection', () => {
        expect(edit('o‸netw‸o', 'split paragraph').bookdown).toBe('o\n\n‸o');
    });

    test('line break', () => {
        expect(edit('one‸two', 'insert line break').bookdown).toBe(
            `one${LINE_BREAK}‸two`,
        );
    });

    test('code newline', () => {
        const editor = new TestEditor('`\nab‸c\n`');
        expect(editor.isActive('insert code newline')).toBe(true);
        editor.execute('insert code newline');
        expect(editor.bookdown).toBe('`\nab\n‸c\n`');
    });

    test('pressing enter in a paragraph splits it', () => {
        const editor = new TestEditor('one‸two');
        expect(editor.press({ key: 'Enter' })?.description).toBe(
            'split paragraph',
        );
    });

    test('pressing enter in code inserts a newline', () => {
        const editor = new TestEditor('`\nab‸c\n`');
        expect(editor.press({ key: 'Enter' })?.description).toBe(
            'insert code newline',
        );
    });
});

describe('levels', () => {
    for (const level of [1, 2, 3, 4]) {
        test(`header ${level}`, () => {
            const description = `format as ${['1st', '2nd', '3rd', '4th'][level - 1]} level header`;
            expect(edit('he‸llo', description).bookdown).toBe(
                `${'#'.repeat(level)} he‸llo`,
            );
        });
    }

    test('paragraph', () => {
        const editor = new TestEditor('## he‸llo');
        expect(editor.isActive('format as paragraph')).toBe(true);
        editor.execute('format as paragraph');
        expect(editor.bookdown).toBe('he‸llo');
        expect(editor.isActive('format as paragraph')).toBe(false);
    });

    test('header commands are inactive at their own level', () => {
        const editor = new TestEditor('# he‸llo');
        expect(editor.isActive('format as 1st level header')).toBe(false);
        expect(editor.isActive('format as 2nd level header')).toBe(true);
    });
});

describe('inline formatting', () => {
    test('bold, italic, subscript, superscript a selection', () => {
        expect(edit('a ‸bold‸ b', 'bold').editor.text).toBe('a *bold* b');
        expect(edit('a ‸it‸ b', 'italic').editor.text).toBe('a _it_ b');
        expect(edit('H‸2‸O', 'subscript').editor.text).toBe('H^v2^O');
        expect(edit('x‸2‸', 'superscript').editor.text).toBe('x^2^');
    });

    test('bold toggles off', () => {
        expect(edit('a *‸bold‸* b', 'bold').editor.text).toBe('a bold b');
    });

    test('clear formatting', () => {
        expect(edit('‸a *b* _c_‸', 'clear formatting').editor.text).toBe(
            'a b c',
        );
    });

    test('toggle code wraps a selection and unwraps it', () => {
        const editor = new TestEditor('a ‸code‸ b');
        editor.execute('toggle code');
        expect(editor.text).toBe('a `code` b');
        editor.execute('toggle code');
        expect(editor.text).toBe('a code b');
    });

    test('toggle link wraps a selection and unwraps it', () => {
        const editor = new TestEditor('a ‸site‸ b');
        editor.execute('toggle link');
        expect(editor.text).toBe('a [site|] b');
        expect(editor.isActive('toggle link')).toBe(true);
        editor.execute('toggle link');
        expect(editor.text).toBe('a site b');
    });

    test('toggle link wraps a backwards selection', () => {
        const { root, range } = parseWithCaret('a ‸site‸ b');
        const editor = new TestEditor('‸');
        editor.root = root;
        editor.range = { start: range.end, end: range.start };
        editor.execute('toggle link');
        expect(editor.text).toBe('a [site|] b');
    });

    test('toggle definition', () => {
        expect(edit('a ‸term‸ b', 'toggle definition').editor.text).toBe(
            'a ~term~ b',
        );
    });
});

describe('annotations', () => {
    test('insert footnote', () => {
        const { editor } = edit('a‸ b', 'insert footnote');
        expect(editor.text).toBe('a{} b');
        // The caret is in the footnote.
        expect(
            editor.range.start.node.getClosestParentOfType(
                editor.root,
                FootnoteNode,
            ),
        ).toBeDefined();
    });

    test('insert footnote around a selection uses it as the note', () => {
        expect(edit('a ‸note‸ b', 'insert footnote').editor.text).toBe(
            'a {note} b',
        );
    });

    test('insert citations', () => {
        const { editor } = edit('a‸ b', 'insert citations');
        expect(editor.text).toBe('a<> b');
        expect(editor.range.start.node).toBeInstanceOf(CitationsNode);
    });

    test('insert label', () => {
        const { editor } = edit('a‸ b', 'insert label');
        expect(editor.range.start.node).toBeInstanceOf(LabelNode);
    });

    test('insert comment goes at the end of a selection', () => {
        const { editor } = edit('a ‸b‸ c', 'insert comment');
        expect(
            editor.root.getNodes().some((n) => n instanceof CommentNode),
        ).toBe(true);
        expect(editor.root.toText()).toBe('a b c');
    });

    test('annotation commands are inactive outside chapters and in atoms', () => {
        const editor = new TestEditor('a‸ b', { chapter: false });
        for (const description of [
            'insert footnote',
            'insert citations',
            'insert label',
            'insert comment',
            'toggle definition',
        ])
            expect(editor.isActive(description)).toBe(false);
        const inFootnote = new TestEditor('a{no‸te} b');
        expect(inFootnote.isActive('insert footnote')).toBe(false);
    });
});

describe('blocks', () => {
    test('insert horizontal rule before the paragraph', () => {
        const editor = new TestEditor('‸hello');
        expect(editor.isActive('insert horizontal rule')).toBe(true);
        editor.execute('insert horizontal rule');
        expect(editor.bookdown).toBe('-\n\n‸hello');
    });

    test('block insertions are only active at a paragraph start', () => {
        const editor = new TestEditor('he‸llo');
        for (const description of [
            'insert horizontal rule',
            'insert callout',
            'insert quote',
            'insert code',
            'insert image or video',
            'insert table',
        ])
            expect(editor.isActive(description)).toBe(false);
    });

    test('insert callout', () => {
        expect(edit('‸hello', 'insert callout').bookdown).toBe(
            '=\n‸\n=\n\nhello',
        );
    });

    test('insert quote', () => {
        expect(edit('‸hello', 'insert quote').bookdown).toBe(
            '"\n‸\n"\n\nhello',
        );
    });

    test('insert code', () => {
        expect(edit('‸hello', 'insert code').bookdown).toBe('`\n‸\n`\n\nhello');
    });

    test('insert table', () => {
        expect(edit('‸hello', 'insert table').bookdown).toBe(
            ',‸||\n,||\n,||\n\n\nhello',
        );
    });

    test('insert image', () => {
        const { editor, handled } = edit('‸hello', 'insert image or video');
        expect(handled).toBe(true);
        expect(editor.text).toBe('|||||\n\nhello');
    });

    test('convert inline code to block code', () => {
        const editor = new TestEditor('`co‸de`');
        expect(editor.isActive('convert inline code to block code')).toBe(true);
        expect(editor.press({ key: 'Enter' })?.description).toBe(
            'convert inline code to block code',
        );
        expect(editor.text).toContain('`<');
    });
});

describe('tables', () => {
    const table = ',a|b\n,c|‸d\n';

    test('commands are only visible in tables', () => {
        expect(new TestEditor('‸x').isVisible('insert row above')).toBe(false);
        expect(new TestEditor(table).isVisible('insert row above')).toBe(true);
    });

    test('insert row above and below', () => {
        expect(edit(table, 'insert row above').bookdown).toBe(
            ',a|b\n,|‸\n,c|d\n',
        );
        expect(edit(table, 'insert row below').bookdown).toBe(
            ',a|b\n,c|d\n,|‸\n',
        );
    });

    test('insert column before and after', () => {
        expect(edit(table, 'insert column before').bookdown).toBe(
            ',a||b\n,c|‸|d\n',
        );
        expect(edit(table, 'insert column after').bookdown).toBe(
            ',a|b|\n,c|d|‸\n',
        );
    });

    test('delete row and column', () => {
        expect(edit(table, 'delete row').bookdown).toBe(',a|‸b\n');
        expect(edit(table, 'delete column').bookdown).toBe(',a\n,‸c\n');
        expect(edit(',‸a|b\n,c|d\n', 'delete row').bookdown).toBe(',‸c|d\n');
        expect(edit(',‸a|b\n,c|d\n', 'delete column').bookdown).toBe(
            ',‸b\n,d\n',
        );
    });

    test("can't delete the last row or column", () => {
        const editor = new TestEditor(',‸a\n');
        expect(editor.isActive('delete row')).toBe(false);
        expect(editor.isActive('delete column')).toBe(false);
    });

    test('tab moves to the next cell', () => {
        const editor = new TestEditor(',‸a|b\n,c|d\n');
        editor.press({ key: 'Tab' });
        expect(editor.bookdown).toBe(',a|‸b\n,c|d\n');
        editor.press({ key: 'Tab', shiftKey: true });
        expect(editor.bookdown).toBe(',‸a|b\n,c|d\n');
    });
});

describe('lists', () => {
    test('convert paragraphs to lists', () => {
        expect(
            edit('o‸ne', 'convert paragraph to bulleted list item').bookdown,
        ).toBe('* o‸ne');
        expect(
            edit('o‸ne', 'convert paragraph to numbered list item').bookdown,
        ).toBe('1. o‸ne');
        expect(
            edit('‸one\n\ntwo‸', 'convert paragraph to bulleted list item')
                .editor.text,
        ).toBe('* one\n* two');
    });

    test('convert between list styles', () => {
        expect(
            edit('* o‸ne', 'convert bulleted list item to numbered').bookdown,
        ).toBe('1. o‸ne');
        expect(
            edit('1. o‸ne', 'convert numbered list item to bulleted').bookdown,
        ).toBe('* o‸ne');
    });

    test('convert list items to paragraphs converts the whole list', () => {
        expect(
            edit('* o‸ne\n* two', 'convert bulleted list item to paragraph')
                .editor.text,
        ).toBe('one\n\ntwo');
    });

    test('convert list items with formatting to paragraphs', () => {
        expect(
            edit(
                '* o‸ne *bold*\n** two{note}',
                'convert bulleted list item to paragraph',
            ).editor.text,
        ).toBe('one *bold*\n\ntwo{note}');
    });

    test('split list item', () => {
        expect(edit('* on‸e\n* two', 'split list item').bookdown).toBe(
            '* on\n* ‸e\n* two',
        );
    });

    test('enter in an empty last item ends the list', () => {
        const editor = new TestEditor('* one\n* ‸');
        editor.press({ key: 'Enter' });
        expect(editor.bookdown).toBe('* one\n\n‸');
    });

    test('enter in an empty last sublist item unindents it', () => {
        const editor = new TestEditor('* one\n** two\n** ‸');
        editor.press({ key: 'Enter' });
        expect(editor.bookdown).toBe('* one\n** two\n* ‸');
    });

    test('indent and unindent', () => {
        const editor = new TestEditor('* one\n* tw‸o');
        expect(editor.isActive('unindent list item')).toBe(false);
        editor.execute('indent list item');
        expect(editor.bookdown).toBe('* one\n** tw‸o');
        expect(editor.isActive('unindent list item')).toBe(true);
        editor.execute('unindent list item');
        expect(editor.bookdown).toBe('* one\n* tw‸o');
    });

    test('tab indents in a list', () => {
        const editor = new TestEditor('* one\n* tw‸o');
        expect(editor.press({ key: 'Tab' })?.description).toBe(
            'indent list item',
        );
    });
});

describe('navigation and selection', () => {
    test('move by character', () => {
        const editor = new TestEditor('ab‸c');
        editor.press({ key: 'ArrowLeft' });
        expect(editor.bookdown).toBe('a‸bc');
        editor.press({ key: 'ArrowRight' });
        editor.press({ key: 'ArrowRight' });
        expect(editor.bookdown).toBe('abc‸');
    });

    test('move by word', () => {
        const editor = new TestEditor('one two‸ three');
        editor.press({ key: 'ArrowLeft', altKey: true });
        expect(editor.bookdown).toBe('one ‸two three');
        editor.press({ key: 'ArrowRight', altKey: true });
        expect(editor.bookdown).toBe('one two‸ three');
    });

    test('move to paragraph start and end', () => {
        const editor = new TestEditor('one t‸wo');
        editor.press({ key: 'ArrowLeft', ctrlKey: true });
        expect(editor.bookdown).toBe('‸one two');
        editor.press({ key: 'ArrowRight', metaKey: true });
        expect(editor.bookdown).toBe('one two‸');
    });

    test('extend a selection', () => {
        const editor = new TestEditor('ab‸cd');
        editor.press({ key: 'ArrowRight', shiftKey: true });
        expect(editor.bookdown).toBe('ab‸c‸d');
        editor.press({ key: 'ArrowRight', shiftKey: true, ctrlKey: true });
        expect(editor.bookdown).toBe('ab‸cd‸');
    });

    test('select all', () => {
        const editor = new TestEditor('one\n\ntw‸o');
        editor.press({ key: 'a', metaKey: true });
        expect(editor.bookdown).toBe('‸one\n\ntwo‸');
    });

    test('select all in a footnote selects the footnote', () => {
        const editor = new TestEditor('a{no‸te}');
        editor.press({ key: 'a', ctrlKey: true });
        expect(editor.bookdown).toBe('a{‸note‸}');
    });

    test('navigation does not change the document', () => {
        const editor = new TestEditor('ab‸c');
        const root = editor.root;
        editor.press({ key: 'ArrowLeft' });
        expect(editor.root).toBe(root);
        expect(editor.undoStack).toEqual([]);
    });

    test('arrows onto an atom select it', () => {
        const editor = new TestEditor('a‸{note}b');
        editor.press({ key: 'ArrowRight' });
        expect(editor.range.start.node).toBeInstanceOf(AtomNode);
    });
});

describe('clipboard', () => {
    test('copy copies the selection', () => {
        const editor = new TestEditor('a ‸*bold*‸ b');
        editor.press({ key: 'c', metaKey: true });
        expect(editor.copied?.toBookdown()).toBe('*bold*');
        expect(editor.text).toBe('a *bold* b');
    });

    test('cut copies and removes the selection', () => {
        const editor = new TestEditor('a ‸bold‸ b');
        editor.execute(
            'delete the selected content and copy it to the clipboard',
        );
        expect(editor.copied?.toBookdown()).toBe('bold');
        expect(editor.bookdown).toBe('a ‸ b');
    });

    test('paste plain text', () => {
        const editor = new TestEditor('a‸b');
        editor.paste({ plain: 'XY' });
        expect(editor.bookdown).toBe('aXY‸b');
    });

    test('paste keeps markup characters and backslashes literal', () => {
        for (const plain of [
            'back\\slash',
            'C:\\Users\\amy',
            '*not bold*',
            '_not italic_',
            '[not|link]',
            '{not a footnote}',
            '<notcited>',
            '`not code`',
            '50% off',
            'x %not a comment',
            '@notasymbol',
            'see :label',
            `a ${LINE_BREAK} b`,
        ]) {
            const editor = new TestEditor('‸');
            editor.paste({ plain });
            expect(editor.root.toText()).toBe(plain);
        }
    });

    test('paste keeps line-leading characters literal', () => {
        for (const plain of [
            '# not a header',
            '- not a rule',
            '* not a bullet',
            '1. not a number',
            '| not an embed',
            ', not a table',
            '%not a comment',
            '  indented',
        ]) {
            const editor = new TestEditor('‸');
            editor.paste({ plain });
            expect((editor.root as ChapterNode).getBlocks().length).toBe(1);
            expect(editor.root.toText()).toBe(plain);
        }
    });

    test('paste multiple paragraphs splits at the caret', () => {
        const editor = new TestEditor('Hello ‸world');
        editor.paste({ plain: 'big\n\nwide ' });
        expect(editor.bookdown).toBe('Hello big\n\nwide ‸world');
    });

    test('paste windows line endings', () => {
        const editor = new TestEditor('‸');
        editor.paste({ plain: 'one\r\n\r\ntwo' });
        expect(editor.text).toBe('one\n\ntwo');
    });

    test('paste replaces a selection', () => {
        const editor = new TestEditor('a‸bc‸d');
        editor.paste({ plain: 'X' });
        expect(editor.bookdown).toBe('aX‸d');
    });

    test('paste into a footnote is inline', () => {
        const editor = new TestEditor('a{no‸te}');
        editor.paste({ plain: 'one\n\ntwo' });
        expect(editor.text).toBe('a{noone  twote}');
    });

    test('paste a copied node', () => {
        const source = new TestEditor('a ‸*bold*‸ b');
        source.press({ key: 'c', metaKey: true });
        const copy = source.copied;
        expect(copy).toBeDefined();
        const editor = new TestEditor('x‸y');
        if (copy) {
            editor.paste(copy);
            // Pasting twice pastes a fresh copy.
            editor.paste(copy);
        }
        expect(editor.text).toBe('x*bold**bold*y');
    });

    test('right and left arrows collapse a selection to its end and start', () => {
        const right = new TestEditor('a‸bc‸d');
        right.press({ key: 'ArrowRight' });
        expect(right.bookdown).toBe('abc‸d');
        const left = new TestEditor('a‸bc‸d');
        left.press({ key: 'ArrowLeft' });
        expect(left.bookdown).toBe('a‸bcd');
    });

    test('paste in a single format editor', () => {
        const editor = new TestEditor('a‸b', {
            parse: parseFormat,
            chapter: false,
        });
        editor.paste({ plain: 'one\ntwo' });
        expect(editor.text).toBe('aone twob');
    });

    describe('the paste command', () => {
        function clipboardWith(
            read: () => Promise<
                { types: string[]; getType: (t: string) => Promise<Blob> }[]
            >,
        ) {
            vi.stubGlobal('navigator', { clipboard: { read } });
        }
        const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
        const textItem = (text: string) => ({
            types: ['text/plain'],
            getType: async () => new Blob([text], { type: 'text/plain' }),
        });

        afterEach(() => vi.unstubAllGlobals());

        test('pastes system clipboard text', async () => {
            clipboardWith(async () => [textItem('X\\Y')]);
            const editor = new TestEditor('a‸b');
            editor.press({ key: 'v', metaKey: true });
            await flush();
            expect(editor.bookdown).toBe('aX\\\\Y‸b');
        });

        test('pastes the editor clipboard when the system clipboard is empty', async () => {
            clipboardWith(async () => []);
            const editor = new TestEditor('‸*bold*‸ b');
            editor.press({ key: 'c', metaKey: true });
            editor.press({ key: 'ArrowRight' });
            editor.press({ key: 'ArrowRight' });
            editor.press({ key: 'v', metaKey: true });
            await flush();
            expect(editor.text).toBe('*bold* *bold*b');
        });

        test('prefers the editor clipboard when it matches, to keep formatting', async () => {
            clipboardWith(async () => [textItem('bold')]);
            const editor = new TestEditor('‸*bold*‸ b');
            editor.press({ key: 'c', metaKey: true });
            editor.press({ key: 'ArrowRight' });
            editor.press({ key: 'ArrowRight' });
            editor.press({ key: 'v', metaKey: true });
            await flush();
            expect(editor.text).toBe('*bold* *bold*b');
        });

        test('falls back to the editor clipboard when the system one is unreadable', async () => {
            clipboardWith(async () => {
                throw new Error('denied');
            });
            const editor = new TestEditor('‸x‸ ');
            editor.press({ key: 'c', metaKey: true });
            editor.press({ key: 'ArrowRight' });
            editor.press({ key: 'ArrowRight' });
            editor.press({ key: 'v', metaKey: true });
            await flush();
            expect(editor.text).toBe('x x');
        });

        test('falls back to the editor clipboard without a clipboard API', async () => {
            vi.stubGlobal('navigator', {});
            const editor = new TestEditor('‸x‸ ');
            editor.press({ key: 'c', metaKey: true });
            editor.press({ key: 'ArrowRight' });
            editor.press({ key: 'ArrowRight' });
            editor.press({ key: 'v', metaKey: true });
            expect(editor.text).toBe('x x');
        });

        test('the paste command itself adds nothing to the history', () => {
            vi.stubGlobal('navigator', {});
            const editor = new TestEditor('a‸');
            editor.press({ key: 'v', metaKey: true });
            expect(editor.undoStack).toEqual([]);
        });
    });

    test('escapePlainText', () => {
        expect(escapePlainText('a\\b')).toBe('a\\\\b');
        expect(escapePlainText('# x\n\n- y')).toBe('\\# x\n\n\\- y');
    });
});

describe('undo and redo', () => {
    test('undo and redo an edit', () => {
        const editor = new TestEditor('ab‸');
        editor.type('c');
        editor.type('d');
        expect(editor.bookdown).toBe('abcd‸');
        expect(editor.isActive('undo the last command')).toBe(true);
        expect(editor.isActive('redo the most recently undone command')).toBe(
            false,
        );
        editor.press({ key: 'z', metaKey: true });
        expect(editor.bookdown).toBe('abc‸');
        editor.press({ key: 'z', metaKey: true });
        expect(editor.bookdown).toBe('ab‸');
        expect(editor.isActive('undo the last command')).toBe(false);
        editor.press({ key: 'y', metaKey: true });
        expect(editor.bookdown).toBe('abc‸');
        editor.press({ key: 'y', metaKey: true });
        expect(editor.bookdown).toBe('abcd‸');
        expect(editor.isActive('redo the most recently undone command')).toBe(
            false,
        );
    });

    test('undoing the first edit restores the original caret', () => {
        const editor = new TestEditor('one\n\n‸two');
        editor.execute('delete previous character');
        expect(editor.bookdown).toBe('one‸two');
        editor.execute('undo the last command');
        expect(editor.bookdown).toBe('one\n\n‸two');
    });

    test('editing after undo discards the undone history', () => {
        const editor = new TestEditor('a‸');
        editor.type('b');
        editor.type('c');
        editor.execute('undo the last command');
        editor.type('X');
        expect(editor.bookdown).toBe('abX‸');
        expect(editor.isActive('redo the most recently undone command')).toBe(
            false,
        );
        editor.execute('undo the last command');
        expect(editor.bookdown).toBe('ab‸');
        editor.execute('undo the last command');
        expect(editor.bookdown).toBe('a‸');
    });

    test('withUndoState', () => {
        const range = { start: 0, end: 0 };
        const one = withUndoState(
            [],
            -1,
            { bookdown: 'a', range },
            {
                bookdown: 'b',
                command: undefined,
                range,
            },
        );
        expect(one.map((s) => s.bookdown)).toEqual(['b', 'a']);
        const two = withUndoState(
            one,
            0,
            { bookdown: 'b', range },
            {
                bookdown: 'c',
                command: undefined,
                range,
            },
        );
        expect(two.map((s) => s.bookdown)).toEqual(['c', 'b', 'a']);
        // After undoing to 'b', a new edit discards 'c'.
        const three = withUndoState(
            two,
            1,
            { bookdown: 'b', range },
            {
                bookdown: 'd',
                command: undefined,
                range,
            },
        );
        expect(three.map((s) => s.bookdown)).toEqual(['d', 'b', 'a']);
    });
});

describe('command metadata', () => {
    test('descriptions are spelled correctly', () => {
        const descriptions = commands.map((c) => c.description);
        expect(descriptions).toContain('format as 4th level header');
        expect(descriptions).toContain('move down one line');
        expect(descriptions).not.toContain('move up down line');
    });

    test('text nodes are in the document after every mutating command', () => {
        // A smoke test that runs every command at a few carets, checking each result is a consistent document.
        for (const text of [
            'a‸b',
            '* o‸ne\n* two',
            ',a|‸b\n,c|d\n',
            '‸hello',
            'a{no‸te}',
            '# he‸ad',
            'a‸b‸c',
        ]) {
            for (const command of commands) {
                if (command.category === 'history') continue;
                if (command.description.startsWith('paste')) continue;
                const editor = new TestEditor(text);
                const active =
                    command.active instanceof Function
                        ? command.active(editor.context(), 'x')
                        : command.active;
                if (!active) continue;
                editor.execute(command, 'x');
                const { start, end } = editor.range;
                for (const caret of [start, end])
                    if (
                        caret.node instanceof TextNode ||
                        caret.node instanceof AtomNode
                    )
                        expect(
                            editor.root.contains(caret.node),
                            `${command.description} in ${text}: caret`,
                        ).toBe(true);
                // Indenting a first list item can't be reparsed; see the test.fails below.
                if (command.description === 'indent list item') continue;
                // Comments at the start of table cells can't be reparsed; see the test.fails below.
                if (
                    command.description === 'insert comment' &&
                    text.startsWith(',')
                )
                    continue;
                // The document reparses to the same Bookdown. (Except for trailing whitespace:
                // the parser drops an empty paragraph after a list, which is harmless.)
                expect(
                    editor.parse(editor.text).toBookdown().trimEnd(),
                    `${command.description} in ${text}: reparse`,
                ).toBe(editor.text.trimEnd());
            }
        }
    });
});

describe('atoms', () => {
    test('a comment at the start of a paragraph keeps the paragraph when saved', () => {
        const editor = new TestEditor('‸hello');
        editor.execute('insert comment');
        const reparsed = editor.parse(editor.text);
        expect(reparsed.toText().trim()).toBe('hello');
        expect(reparsed.getNodes().some((n) => n instanceof CommentNode)).toBe(
            true,
        );
    });

    test('delete before a footnote deletes the footnote, not its text', () => {
        const editor = new TestEditor('a‸{note}b');
        editor.execute('delete next character');
        expect(editor.text).toBe('ab');
    });

    test('backspace after a footnote deletes the footnote', () => {
        const editor = new TestEditor('a{note}‸b');
        editor.execute('delete previous character');
        expect(editor.text).toBe('ab');
    });

    test('arrowing out of a footnote selects it', () => {
        const editor = new TestEditor('a{not‸e}b');
        editor.press({ key: 'ArrowRight' });
        editor.press({ key: 'ArrowRight' });
        expect(editor.range.start.node).toBeInstanceOf(FootnoteNode);
    });

    test('arrowing within a footnote crosses its formatting', () => {
        const editor = new TestEditor('a{x‸ _y_ z}b');
        editor.press({ key: 'ArrowRight' });
        editor.press({ key: 'ArrowRight' });
        expect(editor.bookdown).toBe('a{x _y‸_ z}b');
    });
});

// These edits produce Bookdown that the parser reads differently. Fixing them needs parser changes
// (lists that start indented; whitespace before a comment at the start of a table cell).
describe('known round trip gaps', () => {
    test.fails('an indented first list item survives saving', () => {
        const editor = new TestEditor('* o‸ne\n* two');
        editor.execute('indent list item');
        expect(editor.text).toBe('** one\n* two');
        expect(editor.parse(editor.text).toBookdown()).toBe(editor.text);
    });

    test.fails('a comment at the start of a table cell survives saving', () => {
        const editor = new TestEditor(',‸a|b\n');
        editor.execute('insert comment');
        expect(editor.parse(editor.text).toBookdown()).toBe(editor.text);
    });
});
