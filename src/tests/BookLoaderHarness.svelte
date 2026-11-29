<script lang="ts">
    /** Test-only: the app layout around a BookLoader whose child marks success. */
    import AppLayout from '../routes/(app)/+layout.svelte';
    import BookLoader from '#lib/components/page/BookLoader.svelte';
</script>

<AppLayout>
    <BookLoader><p data-testid="loaded">loaded</p></BookLoader>
</AppLayout>
