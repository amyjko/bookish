import { beforeAll, expect, test, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { writable } from 'svelte/store';
import Parser from '#lib/models/chapter/Parser.js';
import Chapter from '#lib/models/book/Chapter.js';
import Edition from '#lib/models/book/Edition.js';
import type ChapterNode from '#lib/models/chapter/ChapterNode.js';
import ChapterBody from './ChapterBody.svelte';
import { CARET, CHAPTER, EDITION } from '#lib/components/page/Contexts.js';
import type ChapterContext from '#lib/components/page/ChapterContext.js';

// The page state only exists inside a running SvelteKit app; Contexts.ts
// reads it to decide whether a route is editable.
vi.mock('$app/state', () => ({
    page: {
        route: { id: '/(reader)/[bookid]' },
        params: {},
        url: new URL('http://localhost/'),
    },
}));

beforeAll(() => {
    // jsdom doesn't implement matchMedia, which Marginal uses for mobile layout.
    window.matchMedia = (query: string) =>
        ({
            matches: false,
            media: query,
            onchange: null,
            addListener: () => undefined,
            removeListener: () => undefined,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            dispatchEvent: () => false,
        }) as unknown as MediaQueryList;
});

function makeChapterContext(requestLayout: () => void) {
    const context: ChapterContext = {
        chapter: Chapter.fromJSON({
            id: 'test',
            title: 'Test Chapter',
            authors: [],
            image: null,
            numbered: true,
            forthcoming: false,
            text: '',
            uids: [],
        }),
        marginal: writable<string | undefined>(undefined),
        requestLayout,
    };
    return context;
}

function renderChapter(
    markup: string,
    requestLayout: () => void = () => undefined,
) {
    return render(ChapterBody, {
        props: { node: Parser.parseChapter(undefined, markup) },
        context: new Map<symbol, unknown>([
            [CHAPTER, writable(makeChapterContext(requestLayout))],
            [EDITION, writable(undefined)],
            [CARET, writable(undefined)],
        ]),
    });
}

test('renders paragraphs and code blocks', () => {
    const { container } = renderChapter(
        "Hello world, this is a paragraph.\n\n`\nconsole.log('hi');\n`\n",
    );
    expect(container.textContent).toContain(
        'Hello world, this is a paragraph.',
    );
    expect(container.querySelector('code.bookish-code')).not.toBeNull();
});

test('renders footnote content in a marginal', () => {
    const { container } = renderChapter(
        'This is a claim.{And this is the footnote that supports it.}',
    );
    expect(container.textContent).toContain('This is a claim.');
    const footnote = container.querySelector('.bookish-footnote');
    expect(footnote).not.toBeNull();
    expect(footnote?.textContent).toContain(
        'And this is the footnote that supports it.',
    );
});

// Regression (#383): inline parse errors used to fall through Format's
// branches and render as "Unknown segment type node=[object Object]".
test.each([
    ['some *bold text', 'Error: Unclosed *'],
    ['a [broken link here', "Error: Missing '|' in link"],
])('shows the parser’s message for %s', (markup, message) => {
    const { container } = renderChapter(markup);
    expect(container.textContent).toContain(message);
    expect(container.textContent).not.toContain('Unknown segment type');
});

// This guards the marginal layout contract: every render of a marginal
// component must request a chapter-wide layout pass, including re-renders
// caused by content changes. (Marginal components do this in an $effect
// that tracks their rendered inputs; see Footnote.svelte and friends.)
test('lays out marginals on render and again when content changes', async () => {
    const layout = vi.fn();
    const { rerender } = renderChapter('A fact.{A footnote.}', layout);
    await tick();
    expect(layout).toHaveBeenCalled();
    const initialCalls = layout.mock.calls.length;

    await rerender({
        node: Parser.parseChapter(
            undefined,
            'A revised fact.{A revised footnote.}',
        ),
    });
    await tick();
    expect(layout.mock.calls.length).toBeGreaterThan(initialCalls);
});

function renderWithEdition(node: ChapterNode, edition: Edition | undefined) {
    return render(ChapterBody, {
        props: { node },
        context: new Map<symbol, unknown>([
            [CHAPTER, writable(makeChapterContext(() => undefined))],
            [EDITION, writable(edition)],
            [CARET, writable(undefined)],
        ]),
    });
}

function editionWithSymbols(symbols: Record<string, string>) {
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

test('renders symbols as their definitions', () => {
    const edition = editionWithSymbols({ press: 'the *Bookish* press' });
    const { container } = renderWithEdition(
        Parser.parseChapter(edition, '@me: Amy\n\n@me wrote for @press.'),
        edition,
    );
    const symbols = container.querySelectorAll('.bookish-symbol');
    expect(symbols).toHaveLength(2);
    expect(symbols[0].textContent).toBe('Amy');
    expect(symbols[1].querySelector('strong')?.textContent).toBe('Bookish');
    expect(container.textContent).not.toContain('@');
});

test('looks up symbols the parser could not resolve, such as pasted ones', () => {
    const edition = editionWithSymbols({ press: 'the press' });
    const { container } = renderWithEdition(
        Parser.parseChapter(undefined, 'For @press.'),
        edition,
    );
    expect(container.querySelector('.bookish-symbol')?.textContent).toBe(
        'the press',
    );
});

test('renders lines of block symbols as a header and a table', () => {
    const edition = editionWithSymbols({
        header: '# Relevant standards',
        tableHeader: ',Standard| Description',
        row: ',1a| Apply *practices*.',
    });
    const { container } = renderWithEdition(
        Parser.parseChapter(
            edition,
            '@header\n\n@tableHeader| Chapters\n@row| All',
        ),
        edition,
    );
    // Headers render a level down, and get an id to link to.
    const header = container.querySelector('h2');
    expect(header?.textContent).toContain('Relevant standards');
    expect(header?.id).toBe('header-0');
    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(table?.querySelectorAll('tr')).toHaveLength(2);
    expect(table?.querySelector('strong')?.textContent).toBe('practices');
    expect(container.textContent).not.toContain('@');
    expect(container.textContent).not.toContain(',1a');
});

test('renders unknown symbols as written', () => {
    const { container } = renderWithEdition(
        Parser.parseChapter(undefined, 'An @unknown symbol.'),
        undefined,
    );
    expect(container.querySelector('.bookish-symbol')?.textContent).toBe(
        '@unknown',
    );
});
