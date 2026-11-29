<script lang="ts">
    /** A reader page that can't show a book, styled as a title page. */
    import TitlePage from '#lib/components/page/TitlePage.svelte';
    import type { Snippet } from 'svelte';

    interface Props {
        title?: string;
        error?: boolean;
        children?: Snippet;
    }

    let { title = 'No book here', error = false, children }: Props = $props();
</script>

<svelte:head><title>{title}</title></svelte:head>

<TitlePage {title} {error}>
    {#if children}{@render children()}{:else}There’s no book at this address.
        Check the link and try again.{/if}
    {#snippet actions()}<a href="/">Go to bookish.press</a>{/snippet}
</TitlePage>

<style>
    /* Reader error pages have no book theme to load fonts. */
    @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;700&family=Noto+Serif:ital,wght@0,400;1,400&display=swap');
</style>
