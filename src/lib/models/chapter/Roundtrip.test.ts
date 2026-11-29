import { describe, expect, test } from 'vitest';
import Parser from './Parser';
import type Node from './Node';
import TextNode from './TextNode';
import AtomNode from './AtomNode';
import MetadataNode from './MetadataNode';
import ParagraphNode from './ParagraphNode';
import ListNode from './ListNode';
import CodeNode from './CodeNode';
import EmbedNode from './EmbedNode';
import FormatNode from './FormatNode';
import ErrorNode from './ErrorNode';

/**
 * The editor re-serializes the chapter's AST to Bookdown on every save, so any
 * difference between what was parsed and what is written back silently
 * rewrites the author's chapter. These tests pin that down two ways:
 *
 * - Canonical text, the form the serializer itself writes, must come back
 *   byte for byte.
 * - Any other text may be normalized once (smart quotes, list renumbering),
 *   but a second save must not change it again, or every save drifts further.
 */

function roundTrip(text: string) {
    return Parser.parseChapter(undefined, text).toBookdown();
}

/**
 * A description of a tree's meaning, ignoring node identity and how text
 * happens to be split across adjacent text nodes, so that two parses can be
 * compared for whether a save changed what the chapter says.
 */
function shape(node: Node): unknown {
    if (node instanceof TextNode) return node.getText();
    const described: Record<string, unknown> = { type: node.getType() };
    if (node instanceof AtomNode || node instanceof MetadataNode) {
        const meta = node.getMeta();
        if (typeof meta !== 'object' || Array.isArray(meta))
            described.meta = meta;
    }
    if (node instanceof FormatNode) described.format = node.getFormat();
    if (node instanceof ParagraphNode) described.level = node.getLevel();
    if (node instanceof ListNode) described.numbered = node.isNumbered();
    if (node instanceof CodeNode)
        described.code = [
            node.getLanguage(),
            node.isExecutable(),
            node.getPosition(),
        ];
    if (node instanceof EmbedNode)
        described.embed = [
            node.getURL(),
            node.getDescription(),
            node.getPosition(),
        ];
    const children: unknown[] = [];
    for (const child of node.getChildren()) {
        // Errors that are only diagnostics, like an unclosed *, are dropped
        // on saving by design: the save closes the markup instead.
        if (child instanceof ErrorNode && child.toBookdown() === '') continue;
        const childShape = shape(child);
        // Unformatted groups are an artifact of parsing; flatten them.
        const flattened =
            child instanceof FormatNode && child.getFormat() === ''
                ? ((childShape as { children: unknown[] }).children ?? [])
                : [childShape];
        for (const item of flattened) {
            // Merge adjacent text, which the parser splits at escapes.
            if (
                typeof item === 'string' &&
                typeof children[children.length - 1] === 'string'
            )
                children[children.length - 1] += item;
            else children.push(item);
        }
    }
    described.children = children.filter((c) => c !== '');
    return described;
}

/** Canonical Bookdown for every block and inline construct. */
const canonical: [string, string][] = [
    // Blocks
    ['empty chapter', ''],
    ['paragraph', 'Hello world.'],
    ['two paragraphs', 'One.\n\nTwo.'],
    ['header 1', '# Header'],
    ['header 2', '## Header'],
    ['header 3', '### Header'],
    ['header 4', '#### Header'],
    ['header with formatting', '## A *bold* header'],
    ['unordered list', '* One\n* Two\n* Three'],
    ['ordered list', '1. One\n2. Two\n3. Three'],
    ['nested unordered list', '* One\n** Inner\n** Inner two\n* Two'],
    ['nested ordered list', '1. One\n1.. Inner\n2.. Inner two\n2. Two'],
    ['doubly nested list', '* One\n** Two\n*** Three\n* Four'],
    ['list item with formatting', '* A _styled_ item\n* Plain'],
    ['list then paragraph', '* One\n* Two\n\nAfter.'],
    ['code block', '`\nconsole.log(1);\n`'],
    ['code block with language', '`js\nconsole.log(1);\n`'],
    ['executable code block', '`python!\nprint(1)\n`'],
    ['code block with caption', '`js\nconsole.log(1);\n`A *caption*'],
    ['code block with position', '`js\nx\n`<A caption'],
    ['multiline code block', '`\nline one\n\nline three\n`'],
    ['code with backtick', '`\na \\` b\n`'],
    ['code with backslash', '`\na \\ b \\n\n`'],
    ['code with reserved chars', '`\n*_^{}[]<>~@%:x\n`'],
    ['indented code', '`\n    indented\n        more\n`'],
    ['quote', '"\nA quotation.\n"'],
    ['quote with credit', '"\nA quotation.\n"Someone'],
    ['quote with formatted credit', '"\nA quotation.\n"_Someone_, 2020'],
    ['quote with position', '"\nA quotation.\n"<Someone'],
    ['quote with blocks', '"\nOne.\n\nTwo.\n"Someone'],
    ['quote with list', '"\n* One\n* Two\n"'],
    ['callout', '=\nA callout.\n='],
    ['callout with position', '=\nA callout.\n=>'],
    ['callout with blocks', '=\n# Title\n\nBody.\n='],
    ['table', ',A|B\n,C|D\n'],
    ['table with caption', ',A|B\n,C|D\nA *caption*'],
    ['table with position', ',A|B\n<A caption'],
    ['table with formatted cells', ',*A*|_B_\n,`c`|[d|e]\n'],
    ['embed', '|photo.jpg|Alt text|A caption|A credit|'],
    ['embed with empty parts', '|photo.jpg||||'],
    ['embed with position', '|photo.jpg|Alt|Cap|Credit|<'],
    ['embed with formatted caption', '|photo.jpg|Alt|A *bold* caption|_Me_|'],
    ['rule', '-'],
    ['rule between paragraphs', 'One.\n\n-\n\nTwo.'],
    ['empty paragraph between', 'One.\n\n\n\nTwo.'],
    ['trailing empty paragraph', 'One.\n\n'],
    // Inline
    ['bold', 'Some *bold* text.'],
    ['italic', 'Some _italic_ text.'],
    ['superscript', 'E = mc^2^.'],
    ['subscript', 'H^v2^O.'],
    ['nested formatting', '*Bold _and italic_ text*'],
    ['adjacent formatting', '*a*_b_^c^^vd^'],
    ['inline code', 'Call `f()` now.'],
    ['inline code with language', 'Call `f()`js now.'],
    ['inline code with backtick', 'Tick `a\\`b` here.'],
    ['link', 'A [link|https://example.com] here.'],
    ['chapter link', 'See [the intro|intro] and [a label|intro:label].'],
    ['citation', 'A claim<ref>.'],
    ['multiple citations', 'A claim<a,b,c>.'],
    ['footnote', 'A claim{A note.}'],
    ['formatted footnote', 'A claim{A *bold* note.}'],
    ['definition', 'A ~term~gloss here.'],
    ['line break', 'One↩Two'],
    ['inline comment', 'Text %a comment% more.'],
    ['label', ':intro An introduction.'],
    ['label mid paragraph', 'Some :label text.'],
    ['label before punctuation', 'Some _Legion:Scribe_ and :a, :b.'],
    [
        'escaped reserved characters',
        'a \\_ \\* \\` \\< \\^ \\{ \\~ \\[ \\@ \\\\ b',
    ],
    ['escaped percent after space', 'a \\% b'],
    ['escaped label colon', 'time\\:x'],
    ['colon followed by non-letter', 'time: 12:30'],
    ['unknown symbol', 'An @unknown symbol.'],
    ['symbol at start', '@unknown at the start.'],
    ['escaped symbol', 'An \\@escaped symbol.'],
    ['smart quotes', '\u201cQuoted\u201d and it\u2019s \u2018single\u2019.'],
    ['em dash', 'One\u2014two.'],
    ['unescaped specials', 'a > b, c } d, e ] f, g | h, i = j, 50% k'],
];

describe('canonical Bookdown round trips exactly', () => {
    test.each(canonical)('%s', (_, text) => {
        expect(roundTrip(text)).toBe(text);
    });
});

/** Inputs the serializer would never write, which may be normalized once. */
const awkward: string[] = [
    // Every reserved character escaped, including the escape itself.
    '\\_\\*\\`\\<\\>\\^\\{\\}\\~\\[\\]\\@\\:\\%\\\\\\|\\=\\,\\#\\-',
    '\\\\',
    '\\\\\\\\',
    'trailing backslash \\',
    '\\',
    'a\\\\*b*',
    '\\# not a header',
    '\\* not a list',
    '\\- not a rule',
    // Straight quotes and dashes become typographic.
    "\"Quoted\" and it's 'single' -- dash",
    // Unterminated and empty markup.
    '*unclosed bold',
    '_unclosed italic',
    '^unclosed sup',
    '^vunclosed sub',
    '`unclosed code',
    '[unclosed link',
    '[no bar]',
    '[text|unclosed',
    '{unclosed footnote',
    '<unclosed citation',
    '~unclosed definition',
    ' %unclosed comment',
    '**',
    '__',
    '``',
    '{}',
    '<>',
    '[|]',
    '~~',
    ':',
    '@',
    'email me @ home',
    'a @ b @c',
    // Nesting.
    '*bold _italic ^sup^ italic_ bold*',
    '_italic *bold* italic_',
    '*a{footnote *bold*}b*',
    '{a footnote with a <citation> and `code` and [a|link]}',
    '{nested {footnote}}',
    ' %comment with *bold*%',
    '*bold with :label inside*',
    // Headers, lists, blocks in odd shapes.
    '#',
    '#####  Deep header',
    '#No space',
    '*',
    '* ',
    '1.',
    '1. ',
    '* One\n\n* Two',
    '* One\n1. Two',
    '1. One\n* Two',
    '** Starts nested',
    '* One\n*** Skips a level\n* Two',
    '5. Five\n9. Nine',
    '`\n`',
    '`',
    '`js\nunclosed code block',
    '`\n\n\n  code  \n\n\n`',
    '"\n"',
    '"\nunclosed quote',
    '=\n=',
    '=\nunclosed callout',
    ',',
    ',|',
    ',a|b\n,c',
    ',a|b\n\nafter',
    '|',
    '|a',
    '|a|b',
    '|a|b|c',
    '|a|b|c|d',
    '---',
    '- some text after a rule',
    '% a block comment\nText',
    'Text\n\n% a block comment',
    'One\nTwo',
    'One\n\n\nTwo',
    'One\n\n\n\n\n\nTwo',
    '\n\nLeading newlines',
    '   Leading spaces',
    'Trailing spaces   ',
    '\tTab',
    // Content delimiters inside the content they would end.
    ',a\\|b|c',
    '|img.png|alt|cap\\|tion|cre\\|dit|',
    '{a\\}b}',
    'x %a\\%b%',
    '{unclosed\n\n\nNext',
    '~unclosed\n\n\nNext',
    // Escapes whose meaning depends on their neighbors.
    'a \\% b',
    'a\t%b',
    'time\\:x',
    'time\\:X',
    '*time\\:x*',
    '*a \\% b*',
    '\\↩',
    // Text that starts a paragraph the way another block starts.
    '\\%not a comment',
    '\\|not an embed',
    '\\,not a table',
    '\\=',
    '\\"',
    '\\1. not a list',
    '\\-',
    '\\-\\-\\-',
    'Intro\n\n\\@a: not a declaration',
    '@a\\: not a declaration',
    '"\n\\# in a quote\n"',
    '=\n\\- in a callout\n=',
    // Block comments.
    '%closed%\n\nText',
    '% a comment with 50% of a %nested% comment',
    '% ends with an escaped \\%',
    '% a\n% b\n% c',
    // Symbols, which this book has no definitions for.
    '@a: A\n\nUses @a.',
    '@a: A\n@b: B\n\n@a and @b',
    '@bad name: x\n\ntext',
    '@noColon\n\ntext',
];

describe('serialization is idempotent', () => {
    test.each(awkward.map((text) => [JSON.stringify(text), text]))(
        '%s',
        (_, text) => {
            const once = roundTrip(text);
            const twice = roundTrip(once);
            expect(twice).toBe(once);
        },
    );
});

describe('saving does not change what the chapter says', () => {
    test.each(
        [...canonical.map(([, text]) => text), ...awkward].map((text) => [
            JSON.stringify(text),
            text,
        ]),
    )('%s', (_, text) => {
        const parsed = Parser.parseChapter(undefined, text);
        const reparsed = Parser.parseChapter(undefined, parsed.toBookdown());
        expect(shape(reparsed)).toEqual(shape(parsed));
    });
});
