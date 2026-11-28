import BlockNode from './BlockNode';
import type FormatNode from './FormatNode';
import type Node from './Node';
import ParagraphNode from './ParagraphNode';

/**
 * A run of lines that each start with a symbol, whose definitions together
 * make blocks, such as a header, or a table whose rows are each a symbol, with
 * perhaps more cells after it:
 *
 *     @tableHeader| More
 *     @rowOne| cells
 *     @rowTwo
 *
 * Symbols used to be expanded into the text before parsing, so books rely on
 * consecutive symbols' definitions joining into one block. This node keeps the
 * lines, so saving writes them back as written, and keeps the blocks the
 * expanded lines parse into, for rendering. Like a symbol's definition, the
 * blocks are not children: they aren't the chapter's text, so the caret can't
 * enter them and edits can't reach them.
 */
export default class SymbolBlockNode extends BlockNode {
    readonly #lines: string[];
    readonly #blocks: BlockNode[];

    constructor(lines: string[], blocks: BlockNode[]) {
        super();
        this.#lines = lines;
        this.#blocks = blocks;
    }

    getType() {
        return 'symbols';
    }

    /** The lines of Bookdown, as written. */
    getLines() {
        return this.#lines;
    }

    /** The blocks the symbols' definitions expand to. */
    getBlocks() {
        return this.#blocks;
    }

    /** The headers among the expanded blocks, so they can be linked to. */
    getHeaders(): ParagraphNode[] {
        return this.#blocks.flatMap((block) =>
            block
                .getNodes()
                .flatMap((node) =>
                    node instanceof SymbolBlockNode
                        ? node.getHeaders()
                        : node instanceof ParagraphNode && node.getLevel() > 0
                          ? [node]
                          : [],
                ),
        );
    }

    getFormats(): FormatNode[] {
        return [];
    }

    getChildren(): Node[] {
        return [];
    }

    getParentOf(): Node | undefined {
        return undefined;
    }

    toText(): string {
        return this.#blocks.map((block) => block.toText()).join(' ');
    }

    toHTML(): string {
        return this.#blocks.map((block) => block.toHTML()).join('');
    }

    toBookdown(): string {
        return this.#lines.join('\n');
    }

    copy() {
        return new SymbolBlockNode([...this.#lines], this.#blocks) as this;
    }

    withChildReplaced() {
        return undefined;
    }

    withContentInRange(): this | undefined {
        return this.copy();
    }
}
