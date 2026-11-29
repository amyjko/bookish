<script lang="ts">
    import Editions from '#lib/components/page/Editions.svelte';
    import { getBook } from '#lib/components/page/Contexts.js';
    import TitlePage from '#lib/components/page/TitlePage.svelte';
    import Link from '#lib/components/Link.svelte';
    import Section from '#lib/components/app/Section.svelte';
    import Lead from '#lib/components/app/Lead.svelte';
    import Large from '#lib/components/app/Large.svelte';

    let book = getBook();
</script>

{#if $book}
    <Section>
        <Lead><Large>Editions</Large><br />{$book.title}</Lead>

        <Editions />
    </Section>
{:else}
    <TitlePage title="No book here">
        There’s no book at this address. Check the link, or find yours on your
        Write page.
        {#snippet actions()}<Link to="/write">Go to your books</Link>{/snippet}
    </TitlePage>
{/if}
