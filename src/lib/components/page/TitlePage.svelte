<script lang="ts">
    /**
     * A full-page state that looks like a book's title page: a title, a
     * sentence or two below it, and optional links. Used for drafts that are
     * coming soon, and for pages that can't show a book (missing, private, or
     * failed to load). Only genuine failures set `error`, which colors the
     * title; missing and private books are not errors.
     *
     * Fonts come from the book's theme inside a book, and fall back to the
     * app's otherwise, so it reads the same in the reader and the editor.
     */
    import type { Snippet } from 'svelte';

    interface Props {
        title: string;
        error?: boolean;
        children?: Snippet;
        actions?: Snippet;
    }

    let { title, error = false, children, actions }: Props = $props();
</script>

<section class={['title-page', { error }]} role={error ? 'alert' : undefined}>
    <h1>{title}</h1>
    {#if children}<p class="message">{@render children()}</p>{/if}
    {#if actions}<p class="actions">{@render actions()}</p>{/if}
</section>

<style>
    .title-page {
        box-sizing: border-box;
        max-width: 34em;
        margin: 4em auto 0 auto;
        padding: 0 var(--bookish-block-padding, 1rem);
        text-align: center;
        color: var(--bookish-paragraph-color, var(--app-font-color, inherit));
    }

    h1 {
        margin: 0;
        font-size: var(--bookish-title-font-size, 30pt);
        font-family: var(
            --bookish-header-font-family,
            var(--app-font, 'Outfit', sans-serif)
        );
        font-weight: var(--bookish-header-font-weight, 700);
        line-height: var(--bookish-header-line-height, 1.4em);
        text-wrap: balance;
    }

    .error h1 {
        color: var(--bookish-error-color, var(--app-error-color, #b00020));
    }

    p {
        font-family: var(
            --bookish-paragraph-font-family,
            'Noto Serif',
            Georgia,
            serif
        );
        font-size: var(--bookish-paragraph-font-size, 14pt);
        font-weight: var(--bookish-paragraph-font-weight, 400);
        line-height: var(--bookish-paragraph-line-height, 1.6);
        text-wrap: pretty;
    }

    .actions {
        font-family: var(
            --bookish-header-font-family,
            var(--app-font, 'Outfit', sans-serif)
        );
    }

    /* Links look like links in a book, and in the app outside one. */
    .title-page .actions :global(a) {
        color: var(--bookish-link-color, var(--app-interactive-color, #1b499c));
        text-decoration: none;
    }
    .title-page .actions :global(a:hover) {
        text-decoration: underline;
    }
</style>
