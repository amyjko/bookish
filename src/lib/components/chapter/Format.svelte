<script lang="ts">
    import FormatNode from '#lib/models/chapter/FormatNode.js';
    import CitationsNode from '#lib/models/chapter/CitationsNode.js';
    import CommentNode from '#lib/models/chapter/CommentNode.js';
    import DefinitionNode from '#lib/models/chapter/DefinitionNode.js';
    import FootnoteNode from '#lib/models/chapter/FootnoteNode.js';
    import InlineCodeNode from '#lib/models/chapter/InlineCodeNode.js';
    import LabelNode from '#lib/models/chapter/LabelNode.js';
    import SymbolNode from '#lib/models/chapter/SymbolNode.js';
    import LinkNode from '#lib/models/chapter/LinkNode.js';
    import TextNode from '#lib/models/chapter/TextNode.js';
    import ErrorNode from '#lib/models/chapter/ErrorNode.js';
    import Problem from './Problem.svelte';
    import ErrorMessage from './ErrorMessage.svelte';

    import Citations from './Citations.svelte';
    import Definition from './Definition.svelte';
    import Footnote from './Footnote.svelte';
    import InlineCode from './InlineCode.svelte';
    import Label from './Label.svelte';
    import SymbolView from './Symbol.svelte';
    import Link from './Link.svelte';
    import Comment from './Comment.svelte';
    import Text from './Text.svelte';
    import Format from './Format.svelte';
    import { isChapterEditable, isEditionEditable } from '../page/Contexts';
    import LineBreakNode from '../../models/chapter/LineBreakNode';
    import LineBreak from './LineBreak.svelte';

    interface Props {
        node: FormatNode;
        placeholder?: string | undefined;
    }

    let { node, placeholder = undefined }: Props = $props();

    let format = $derived(node.getFormat());
    let tag =
        $derived(format === '*'
            ? 'strong'
            : format === '_'
            ? 'em'
            : format === '^'
            ? 'sup'
            : format === 'v'
            ? 'sub'
            : 'span');

    let showPlaceholder =
        $derived(node.isEmptyText() &&
        placeholder !== undefined &&
        (isChapterEditable() || isEditionEditable()));
</script>

<svelte:element
    this={tag}
    data-nodeid={node.nodeID}
    class={`format ${showPlaceholder ? 'bookish-editor-placeholder' : ''}`}
    >{#each node.getSegments() as segment (segment.nodeID)}{#if segment instanceof TextNode}<Text
                node={segment}
                placeholder={showPlaceholder && node.getSegments().length === 1
                    ? placeholder
                    : undefined}
            />{:else if segment instanceof LineBreakNode}<LineBreak
                node={segment}
            />
        {:else if segment instanceof InlineCodeNode}<InlineCode
                node={segment}
            />{:else if segment instanceof LinkNode}<Link
                node={segment}
            />{:else if segment instanceof CitationsNode}<Citations
                node={segment}
            />{:else if segment instanceof DefinitionNode}<Definition
                node={segment}
            />{:else if segment instanceof FootnoteNode}<Footnote
                node={segment}
            />{:else if segment instanceof LabelNode}<Label
                node={segment}
            />{:else if segment instanceof CommentNode}<Comment
                node={segment}
            />{:else if segment instanceof SymbolNode}<SymbolView
                node={segment}
            />{:else if segment instanceof FormatNode}<Format
                node={segment}
            />{:else if segment instanceof ErrorNode}<ErrorMessage
                node={segment}
            />{:else}<Problem
                >Unknown segment type {(segment as object).constructor
                    .name}</Problem
            >{/if}{/each}</svelte:element
>

<style>
    .bookish-editor-placeholder {
        color: var(--app-muted-color);
        font-style: italic;
    }

    strong,
    b {
        font-weight: var(--bookish-bold-font-weight);
    }
</style>
