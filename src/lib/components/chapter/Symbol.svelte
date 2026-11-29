<script lang="ts">
    import type SymbolNode from '#lib/models/chapter/SymbolNode.js';
    import Parser from '#lib/models/chapter/Parser.js';
    import Atom from './Atom.svelte';
    import Format from './Format.svelte';
    import { getEdition, getRoot } from '../page/Contexts';

    interface Props {
        node: SymbolNode;
    }

    let { node }: Props = $props();

    let edition = getEdition();
    let root = getRoot();

    // The parser resolves the definition from the chapter's declarations, then
    // the edition's symbols. A symbol in the chapter that it couldn't resolve,
    // such as one pasted into the editor, is looked up again here. Symbols
    // inside a definition aren't in the chapter, so a definition that refers
    // to itself can't recurse forever.
    let definition = $derived.by(() => {
        const parsed = node.getDefinition();
        if (parsed !== undefined) return parsed;
        if ($root === undefined || $root.getParentOf(node) === undefined)
            return undefined;
        const symbols = $root.getSymbols();
        const text =
            symbols[node.getName()] ?? $edition?.getSymbols()[node.getName()];
        return text === undefined
            ? undefined
            : Parser.parseFormat($edition, text, symbols);
    });
</script>

<Atom {node}
    ><span class="bookish-symbol" data-nodeid={node.nodeID}
        >{#if definition}<Format node={definition} />{:else}@{node.getName()}{/if}</span
    ></Atom
>
