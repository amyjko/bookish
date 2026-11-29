import AtomNode from './AtomNode';
import type Caret from './Caret';
import type FormatNode from './FormatNode';
import type Node from './Node';
import TextNode from './TextNode';

/**
 * A use of a symbol, `@name`, declared either at the top of the chapter
 * (`@name: definition`) or in the edition's symbols.
 *
 * The node keeps the name, so that saving writes `@name` back rather than the
 * definition, and expands it only when rendering. The parser resolves the
 * definition while it still knows the chapter's declarations and the edition's
 * symbols, and stores it here for rendering. The definition is deliberately not
 * a child: it isn't part of this chapter's text, so the caret can't enter it
 * and edits can't reach it. A symbol with no definition renders as `@name`.
 */
export default class SymbolNode extends AtomNode<string> {
    readonly #definition: FormatNode | undefined;

    constructor(name: string, definition?: FormatNode) {
        super(name);
        this.#definition = definition;
    }

    getType() {
        return 'symbol';
    }

    getName() {
        return this.getMeta();
    }

    /** The parsed definition, or undefined if the symbol isn't defined. */
    getDefinition() {
        return this.#definition;
    }

    getDefaultCaret(): Caret {
        return { node: this, index: 0 };
    }

    toText(): string {
        return this.#definition
            ? this.#definition.toText()
            : `@${this.getMeta()}`;
    }

    toHTML(): string {
        return this.#definition
            ? this.#definition.toHTML()
            : new TextNode(`@${this.getMeta()}`).toHTML();
    }

    toBookdown(): string {
        return `@${this.getMeta()}`;
    }

    getParentOf(): Node | undefined {
        return undefined;
    }

    copy() {
        return new SymbolNode(this.getMeta(), this.#definition) as this;
    }

    withMeta(name: string) {
        return new SymbolNode(name);
    }

    withChildReplaced() {
        return undefined;
    }

    withContentInRange(): this | undefined {
        return this.copy();
    }
}
