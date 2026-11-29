<script lang="ts">
    import TitlePage from '#lib/components/page/TitlePage.svelte';
    import Link from '#lib/components/Link.svelte';
</script>

<TitlePage title="No book here">
    There’s no book at this address. Check the link, or find yours on your Write
    page.
    {#snippet actions()}<Link to="/write">Go to your books</Link>{/snippet}
</TitlePage>
