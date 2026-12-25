<script lang="ts">
    import type TableNode from '#lib/models/chapter/TableNode.js';
    import type EmbedNode from '#lib/models/chapter/EmbedNode.js';
    import Format from './Format.svelte';
    import type CodeNode from '#lib/models/chapter/CodeNode.js';
    import type FormatNode from '#lib/models/chapter/FormatNode.js';
    import Positioned from './Positioned.svelte';
    import { getCaret, isChapterEditable } from '../page/Contexts';

    interface Props {
        node: TableNode | EmbedNode | CodeNode;
        caption: FormatNode | undefined;
        credit?: FormatNode | undefined;
        focusable?: boolean;
        children?: import('svelte').Snippet;
    }

    let {
        node,
        caption,
        credit = undefined,
        focusable = true,
        children
    }: Props = $props();

    let editable = isChapterEditable();
    let caret = getCaret();

    let selected = $derived($caret?.range?.start.node === node);

    function focusFigure() {
        if (!editable || $caret === undefined) return;
        // if (node instanceof EmbedNode) {
        //     return $caret.setCaret({
        //         start: { node, index: 0 },
        //         end: { node, index: 0 },
        //     });
        // } else {
        const firstCaret = node.getFirstCaret();
        if (firstCaret)
            $caret.setCaret({
                start: firstCaret,
                end: firstCaret,
            });
        // }
    }
</script>

<Positioned position={node.getPosition()}>
    <figure class="bookish-figure" data-nodeid={node.nodeID}>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
            class={{ selected }}
            role={focusable ? 'button' : undefined}
            tabindex={focusable ? 0 : undefined}
            onmousedown={focusable ? focusFigure : null}
            onkeydown={(event) =>
                event.key === ' ' || event.key === 'Enter'
                    ? focusFigure()
                    : null}
        >
            {@render children?.()}
        </div>
        {#if caption !== undefined}
            <figcaption class="caption">
                {#if caption}
                    <Format node={caption} placeholder="caption" />
                {/if}
                {#if credit}
                    <aside class="credit">
                        <Format node={credit} placeholder="credit" />
                    </aside>
                {/if}
            </figcaption>
        {/if}
    </figure>
</Positioned>

<style>
    figure {
        margin: 0;
        margin-block-start: 0;
        margin-block-end: 0;
        margin-inline-start: 0;
        margin-inline-end: 0;
    }

    .selected {
        filter: opacity(50%);
    }

    .caption {
        text-align: center;
        color: var(--bookish-muted-color);
        line-height: var(--bookish-paragraph-line-height-tight);
        font-size: var(--bookish-block-font-size);
        margin-top: var(--bookish-block-padding);
        margin-bottom: var(--bookish-block-padding);
    }

    .credit {
        display: block;
        position: absolute;
        top: calc(-1.2 * var(--bookish-block-padding));
        right: var(--bookish-block-padding);
        text-align: right;
        font-style: italic;
        font-size: var(--bookish-small-font-size);
    }

    figcaption {
        position: relative;
    }
</style>
