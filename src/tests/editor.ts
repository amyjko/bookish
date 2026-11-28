/**
 * A headless stand-in for BookishEditor: it parses Bookdown with caret markers, builds the same
 * caret context the editor builds, and executes commands the way the editor does, so tests can
 * describe edits as Bookdown before and after.
 *
 * Mark the caret with ‸, or a selection with two ‸'s (start first). The markers must be in text.
 */
import Parser from '#lib/models/chapter/Parser.js';
import TextNode from '#lib/models/chapter/TextNode.js';
import type Node from '#lib/models/chapter/Node.js';
import type RootNode from '#lib/models/chapter/RootNode.js';
import type Caret from '#lib/models/chapter/Caret.js';
import type { CaretRange } from '#lib/models/chapter/Caret.js';
import { caretRangeToIndexRange } from '#lib/models/chapter/Caret.js';
import commands from '#lib/components/editor/Commands.js';
import type Command from '#lib/components/editor/Command.js';
import type CaretContext from '#lib/components/editor/CaretContext.js';
import type {
    Accent,
    PasteContent,
} from '#lib/components/editor/CaretContext.js';
import type UndoState from '#lib/components/editor/UndoState.js';
import {
    commandMatches,
    getCaretContext,
    getHistoryState,
    getPasteEdit,
    withUndoState,
    type Keystroke,
} from '#lib/components/editor/Editing.js';

export const CARET = '‸';

export type Parse = (bookdown: string) => RootNode;
export const parseChapter: Parse = (text) =>
    Parser.parseChapter(undefined, text);
export const parseFormat: Parse = (text) => Parser.parseFormat(undefined, text);

/** Parse Bookdown with caret markers into a root without the markers and the range they marked. */
export function parseWithCaret(
    bookdown: string,
    parse: Parse = parseChapter,
): { root: RootNode; range: CaretRange } {
    let root = parse(bookdown);
    const carets: Caret[] = [];
    for (const text of root.getTextNodes()) {
        const content = text.getText();
        if (!content.includes(CARET)) continue;
        // Find the marker positions in the text without markers.
        const indexes: number[] = [];
        let stripped = '';
        for (const char of content) {
            if (char === CARET) indexes.push(stripped.length);
            else stripped += char;
        }
        const replacement = new TextNode(stripped);
        const revised = root.withNodeReplaced(text, replacement);
        if (revised === undefined || !revised.contains(replacement))
            throw new Error(`Couldn't place the caret in "${content}"`);
        root = revised as RootNode;
        for (const index of indexes) carets.push({ node: replacement, index });
    }
    if (carets.length === 0 || carets.length > 2)
        throw new Error(
            `Expected one or two ${CARET} markers in text, found ${carets.length}`,
        );
    return {
        root,
        range: { start: carets[0], end: carets[carets.length - 1] },
    };
}

/** Render the root as Bookdown with markers where the range's carets are, if they're in text. */
export function renderWithCaret(root: RootNode, range: CaretRange): string {
    const marks = new Map<TextNode, number[]>();
    for (const caret of range.start === range.end ||
    (range.start.node === range.end.node &&
        range.start.index === range.end.index)
        ? [range.start]
        : [range.start, range.end]) {
        if (!(caret.node instanceof TextNode)) continue;
        if (!root.contains(caret.node))
            throw new Error(
                `The caret is in "${caret.node.getText()}", which isn't in the document`,
            );
        marks.set(caret.node, [...(marks.get(caret.node) ?? []), caret.index]);
    }
    let marked: Node = root;
    for (const [text, indexes] of marks) {
        let content = text.getText();
        for (const index of indexes.toSorted((a, b) => b - a))
            content = content.slice(0, index) + CARET + content.slice(index);
        marked = marked.withNodeReplaced(text, new TextNode(content)) ?? marked;
    }
    return marked.toBookdown();
}

export function findCommand(description: string): Command {
    const command = commands.find((c) => c.description === description);
    if (command === undefined)
        throw new Error(`There's no command described as "${description}"`);
    return command;
}

/** A headless editor of the given Bookdown, with the caret where the markers are. */
export class TestEditor {
    root: RootNode;
    range: CaretRange;
    readonly parse: Parse;
    readonly chapter: boolean;
    accent: Accent | undefined = undefined;
    undoStack: UndoState[] = [];
    undoPosition = -1;
    clipboard: Node | undefined = undefined;
    copied: Node | undefined = undefined;

    constructor(
        bookdown: string,
        options: { parse?: Parse; chapter?: boolean } = {},
    ) {
        this.parse = options.parse ?? parseChapter;
        this.chapter = options.chapter ?? true;
        const { root, range } = parseWithCaret(bookdown, this.parse);
        this.root = root;
        this.range = range;
    }

    /** The current Bookdown, with caret markers. */
    get bookdown() {
        return renderWithCaret(this.root, this.range);
    }

    /** The current Bookdown, without caret markers. */
    get text() {
        return this.root.toBookdown();
    }

    context(): CaretContext {
        return getCaretContext(this.root, this.range, this.chapter, {
            undoStack: this.undoStack,
            undoPosition: this.undoPosition,
            undo: () => this.restore(true),
            redo: () => this.restore(false),
            clipboard: this.clipboard,
            handleCopy: (node) => {
                this.clipboard = node;
                this.copied = node;
            },
            handlePaste: (context, content, save) =>
                this.paste(content, save, context),
            setAccent: (accent) => (this.accent = accent),
            getAccent: () => this.accent,
        });
    }

    isVisible(description: string) {
        const command = findCommand(description);
        return command.visible instanceof Function
            ? command.visible(this.context())
            : command.visible;
    }

    isActive(description: string, key?: string) {
        const command = findCommand(description);
        return command.active instanceof Function
            ? command.active(this.context(), key)
            : command.active;
    }

    /** Execute a command, as BookishEditor's executeCommand does. Returns true if it handled it. */
    execute(command: Command | string, key = '', code = ''): boolean {
        if (typeof command === 'string') command = findCommand(command);
        const result = command.handler(
            this.context(),
            {
                getCaretOnLine: (caret: Caret) => caret,
            },
            key,
            code,
        );
        if (result === true) return true;
        if (result === undefined) return false;
        if (result.root === this.root && command.mutates)
            throw new Error(`Immutability violation on ${command.description}`);
        const previous = this.range;
        if (
            command.category !== 'navigation' &&
            command.category !== 'selection' &&
            command.category !== 'history' &&
            result.root !== this.root
        )
            this.record(
                result.root as RootNode,
                result.range,
                previous,
                command,
            );
        else {
            this.root = result.root as RootNode;
        }
        this.range = { start: result.range.start, end: result.range.end };
        return true;
    }

    /** Find the command a keystroke invokes, as BookishEditor's handleKey does, and execute it. */
    press(stroke: Partial<Keystroke>, press = false): Command | undefined {
        const event: Keystroke = {
            key: '',
            code: '',
            shiftKey: false,
            altKey: false,
            ctrlKey: false,
            metaKey: false,
            ...stroke,
        };
        const context = this.context();
        return commands.find(
            (command) =>
                commandMatches(command, context, event, press) &&
                this.execute(command, event.key, event.code),
        );
    }

    /** Type the characters, as keypresses. */
    type(text: string) {
        for (const key of text) this.press({ key }, true);
    }

    paste(
        content: PasteContent | Node,
        save = true,
        context: CaretContext = this.context(),
    ) {
        const edit = getPasteEdit(context, content);
        if (edit === undefined) return undefined;
        if (save) {
            this.record(edit.root as RootNode, edit.range, this.range);
            this.range = edit.range;
            return undefined;
        }
        return edit;
    }

    private record(
        root: RootNode,
        range: CaretRange,
        previous: CaretRange,
        command?: Command,
    ) {
        const after = caretRangeToIndexRange(root, range);
        if (after !== undefined)
            this.undoStack = withUndoState(
                this.undoStack,
                this.undoPosition,
                {
                    bookdown: this.root.toBookdown(),
                    range: caretRangeToIndexRange(this.root, previous),
                },
                { bookdown: root.toBookdown(), command, range: after },
            );
        this.undoPosition = 0;
        this.root = root;
    }

    private restore(undo: boolean) {
        const restored = getHistoryState(
            this.undoStack,
            this.undoPosition,
            undo,
            this.parse,
        );
        if (restored === undefined) return undefined;
        this.root = restored.root;
        this.undoPosition = restored.position;
        return { root: restored.root, range: restored.range };
    }
}
