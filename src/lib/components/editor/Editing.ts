/**
 * The parts of BookishEditor that don't depend on the DOM: what's around the caret,
 * which command a keystroke invokes, pasting, and undo history. Kept here so they can be tested headlessly.
 */
import type { CaretRange, IndexRange } from '#lib/models/chapter/Caret.js';
import { indexRangeToCaretRange } from '#lib/models/chapter/Caret.js';
import ErrorNode from '#lib/models/chapter/ErrorNode.js';
import type RootNode from '#lib/models/chapter/RootNode.js';
import type Edit from '#lib/models/chapter/Edit.js';
import Node from '#lib/models/chapter/Node.js';
import ChapterNode from '#lib/models/chapter/ChapterNode.js';
import ParagraphNode from '#lib/models/chapter/ParagraphNode.js';
import TextNode from '#lib/models/chapter/TextNode.js';
import AtomNode from '#lib/models/chapter/AtomNode.js';
import FormatNode from '#lib/models/chapter/FormatNode.js';
import BlocksNode from '#lib/models/chapter/BlocksNode.js';
import BlockNode from '#lib/models/chapter/BlockNode.js';
import ListNode from '#lib/models/chapter/ListNode.js';
import TableNode from '#lib/models/chapter/TableNode.js';
import MetadataNode from '#lib/models/chapter/MetadataNode.js';
import CodeNode from '#lib/models/chapter/CodeNode.js';
import EmbedNode from '#lib/models/chapter/EmbedNode.js';
import Parser from '#lib/models/chapter/Parser.js';
import { LINE_BREAK } from '#lib/models/chapter/Symbols.js';
import type CaretContext from './CaretContext';
import type { PasteContent } from './CaretContext';
import type Command from './Command';
import type UndoState from './UndoState';

/** The parts of the caret context that the editor provides, rather than the document. */
export type CaretServices = Pick<
    CaretContext,
    | 'undoStack'
    | 'undoPosition'
    | 'undo'
    | 'redo'
    | 'clipboard'
    | 'handleCopy'
    | 'handlePaste'
    | 'setAccent'
    | 'getAccent'
>;

/** True if the range is a caret at the very start of the format it's in. */
export function isAtParagraphStart(root: RootNode, range: CaretRange) {
    if (
        range.start.node !== range.end.node ||
        range.start.index !== range.end.index ||
        !(range.start.node instanceof TextNode)
    )
        return false;

    const firstCaret = range.start.node.getFormatRoot(root)?.getFirstCaret();
    return (
        firstCaret !== undefined &&
        firstCaret.node === range.start.node &&
        firstCaret.index === range.start.index
    );
}

/** Describe what's around the given range in the given root, for commands to decide what to do. */
export function getCaretContext(
    root: RootNode,
    range: CaretRange,
    chapter: boolean,
    services: CaretServices,
): CaretContext {
    // Determine whether the range contains a list
    let inside = false;
    let includesList = false;
    for (const n of root.getNodes()) {
        if (n === range.start.node) inside = true;
        if (
            inside &&
            n.getClosestParentMatching(root, (p) => p instanceof ListNode) !==
                undefined
        )
            includesList = true;
        if (n === range.end.node) inside = false;
    }

    // Nearest parents first.
    const parents = (root.getParentsOf(range.start.node) ?? []).reverse();
    const find = <T>(kind: Function) =>
        parents.find((n) => n instanceof kind) as T | undefined;

    const isTextOrAtom = (node: Node) =>
        node instanceof TextNode ||
        node instanceof AtomNode ||
        node instanceof EmbedNode;

    return {
        chapter,
        // We make a new range so that setting it always causes a re-render
        range: { start: range.start, end: range.end },
        start: range.start,
        end: range.end,
        isSelection:
            range.start.node !== range.end.node ||
            range.start.index !== range.end.index,
        root,
        blocks: find<BlocksNode>(BlocksNode),
        paragraph: find<ParagraphNode>(ParagraphNode),
        block: find<BlockNode>(BlockNode),
        code: find<CodeNode>(CodeNode),
        list: find<ListNode>(ListNode),
        atom: find<AtomNode<any>>(AtomNode),
        meta: find<MetadataNode<any>>(MetadataNode),
        includesList,
        table: find<TableNode>(TableNode),
        formatRoot:
            range.end.node instanceof TextNode ||
            range.end.node instanceof AtomNode
                ? range.end.node.getFormatRoot(root)
                : undefined,
        startIsText: range.start.node instanceof TextNode,
        endIsText: range.end.node instanceof TextNode,
        startIsTextOrAtom: isTextOrAtom(range.start.node),
        endIsTextOrAtom: isTextOrAtom(range.end.node),
        atParagraphStart: isAtParagraphStart(root, range),
        ...services,
    };
}

/** The parts of a keyboard event that select a command. */
export type Keystroke = Pick<
    KeyboardEvent,
    'key' | 'code' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'
>;

/** True if the command's signature matches the keystroke and it's active in the context. */
export function commandMatches(
    command: Command,
    context: CaretContext,
    event: Keystroke,
    press: boolean,
) {
    return (
        (command.press === undefined || command.press === press) &&
        (command.shift === undefined || command.shift === event.shiftKey) &&
        (command.alt === undefined || command.alt === event.altKey) &&
        (command.control === undefined ||
            command.control === (event.ctrlKey || event.metaKey)) &&
        (command.key === undefined ||
            (Array.isArray(command.key) && command.key.includes(event.key)) ||
            (command.key instanceof Function && command.key(event.key)) ||
            command.key === event.key) &&
        (command.code === undefined || command.code === event.code) &&
        (command.active === true ||
            (command.active instanceof Function &&
                command.active.call(undefined, context, event.key)))
    );
}

/**
 * Escape plain text so that it parses as exactly that text, and not as Bookdown markup.
 * Escaping any character with a backslash makes it literal, so we escape
 * every character that could start markup inside a paragraph, and the characters
 * at the start of a line that could start another kind of block or be skipped as whitespace.
 */
export function escapePlainText(text: string) {
    return (
        text
            // Normalize Windows and old Mac line endings.
            .replace(/\r\n?/g, '\n')
            // Backslashes first, so we don't escape the escapes added below.
            .replace(/([\\_*`@~:^<>{}[\]%])/g, '\\$1')
            .replace(new RegExp(LINE_BREAK, 'g'), `\\${LINE_BREAK}`)
            // Block markers and whitespace at the start of each line.
            .replace(/^([#\-|,"=\s]|[0-9]+\.)/gm, (match) =>
                // Don't escape the newlines that separate lines.
                match === '\n' ? match : `\\${match}`,
            )
    );
}

/** Parse plain text to paste in the given context. */
export function parsePlainText(context: CaretContext, text: string): Node {
    const escaped = escapePlainText(text);
    // If we're pasting text into a paragraph node, then we parse it as a series of paragraphs.
    return context.block instanceof ParagraphNode && context.atom === undefined
        ? Parser.parseChapter(undefined, escaped)
        : // Otherwise parse as just a format node, replacing all text newlines with a space.
          Parser.parseFormat(undefined, escaped.replaceAll('\n', ' '));
}

/** Compute the edit that pastes the given content at the context's caret, replacing any selection. */
export function getPasteEdit(
    context: CaretContext,
    content: PasteContent | Node,
): Edit {
    const node =
        content instanceof Node
            ? content
            : content.plain === undefined
              ? undefined
              : parsePlainText(context, content.plain);
    if (node === undefined) return;

    // Track revisions in these two variables.
    let newRoot: RootNode = context.root;
    let newCaret = context.start;

    // Is there any text to remove? Remove it first.
    if (context.isSelection) {
        const edit = newRoot.withRangeFormatted(context.range, undefined);
        if (
            edit === undefined ||
            !(
                edit.root instanceof ChapterNode ||
                edit.root instanceof FormatNode
            )
        )
            return;
        newRoot = edit.root;
        newCaret = edit.range.start;
    }

    // Find the parents of the caret node in the revised root, from furthest to nearest.
    const parents = newRoot.getParentsOf(newCaret.node);
    if (parents === undefined) return;

    // Pop parents, nearest to farthest, searching for one that handles an insertion.
    while (parents.length > 0) {
        const parent = parents.pop();
        if (parent === undefined) break;
        // It's critical that we insert a copy and not the node in case people copy multiple times. A node can only appear once in a tree.
        const edit = parent.withNodeInserted(newCaret, node.copy());
        if (edit === undefined) continue;
        const revisedRoot =
            parent === newRoot
                ? (edit.root as RootNode)
                : newRoot.withNodeReplaced(parent, edit.root);
        if (revisedRoot === undefined) return;
        return { root: revisedRoot, range: edit.range };
    }
}

/**
 * Add an edit to the undo history, which is ordered from newest to oldest, with the given position marking the current state.
 * If the history is empty, the state before the edit is saved first, so it can be undone to.
 * Any states that were undone are discarded, since the edit changes history.
 */
export function withUndoState(
    stack: UndoState[],
    position: number,
    before: { bookdown: string; range: IndexRange | undefined },
    after: UndoState,
): UndoState[] {
    let history = stack;
    if (history.length === 0 && before.range !== undefined)
        history = [
            {
                bookdown: before.bookdown,
                command: undefined,
                range: before.range,
            },
        ];
    return [after, ...(position > 0 ? history.slice(position) : history)];
}

/**
 * Restore the state one step back (undo) or forward (redo) in the undo history, if there is one.
 * If the saved range can't be restored, the caret goes to the start, so it's never left in a stale tree.
 */
export function getHistoryState(
    stack: UndoState[],
    position: number,
    undo: boolean,
    parse: (bookdown: string) => RootNode | undefined,
): { root: RootNode; range: CaretRange; position: number } | undefined {
    const newPosition = position + (undo ? 1 : -1);
    const state = stack[newPosition];
    if (state === undefined) return;
    const root = parse(state.bookdown);
    if (root === undefined || root instanceof ErrorNode) return;
    const first = root.getFirstCaret();
    const range =
        indexRangeToCaretRange(root, state.range) ??
        (first === undefined ? undefined : { start: first, end: first });
    if (range === undefined) return;
    return { root, range, position: newPosition };
}
