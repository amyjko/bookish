<script lang="ts">
    /**
     * Shown when Bookish refuses to save an author's edits (for example,
     * because their access was revoked while they were writing). The edits
     * are still on screen; this explains what happened and lets the author
     * copy them before they're lost.
     */
    import Button from '../app/Button.svelte';
    import { getUnsaved } from './Contexts';

    interface Props {
        /** Reloads the page; replaceable for tests. */
        reload?: () => void;
    }

    let { reload = () => location.reload() }: Props = $props();

    const unsaved = getUnsaved();

    let copied = $state(false);
    let fallback: HTMLTextAreaElement | undefined = $state(undefined);
    let showFallback = $state(false);

    let text = $derived(
        ($unsaved?.chapters ?? [])
            .map((chapter) => `${chapter.title}\n\n${chapter.text}`)
            .join('\n\n\n'),
    );

    async function copy() {
        try {
            await navigator.clipboard.writeText(text);
            copied = true;
        } catch {
            // Some browsers refuse the clipboard; offer the text to select.
            showFallback = true;
        }
    }

    $effect(() => {
        if (showFallback && fallback) {
            fallback.focus();
            fallback.select();
        }
    });
</script>

{#if $unsaved}
    <section class="unsaved" role="alert" aria-labelledby="unsaved-title">
        <p id="unsaved-title">
            <strong>Your latest changes couldn’t be saved</strong> because you
            no longer have permission to edit
            {$unsaved.chapters.length === 1
                ? `“${$unsaved.chapters[0].title}”`
                : 'these chapters'}. They’re still here; copy them before you
            leave.
        </p>
        <div class="actions">
            <Button tooltip="copy unsaved text" command={copy}
                >{copied ? 'copied' : 'copy unsaved text'}</Button
            >
            <Button
                tooltip="discard unsaved changes and reload"
                command={reload}>discard and reload</Button
            >
        </div>
        {#if showFallback}
            <textarea
                bind:this={fallback}
                readonly
                aria-label="Unsaved text"
                rows="6">{text}</textarea
            >
        {/if}
    </section>
{/if}

<style>
    .unsaved {
        box-sizing: border-box;
        width: 100%;
        max-width: 50em;
        margin: var(--app-chrome-padding) auto;
        padding: var(--app-chrome-padding);
        padding-left: calc(2 * var(--app-chrome-padding));
        /* The app's Instructions pattern (a rule down the left side), with
           the rule in the error color as the notice's one red accent. */
        border-left: var(--app-chrome-border-size) solid var(--app-error-color);
        background: var(--app-background-color);
        color: var(--app-font-color);
        font-family: var(--app-font);
        font-size: var(--app-chrome-font-size);
        display: flex;
        flex-direction: column;
        gap: var(--app-chrome-padding);
    }
    p {
        margin: 0;
    }
    strong {
        font-weight: 700;
    }
    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--app-chrome-padding);
    }
    textarea {
        width: 100%;
        font-family: var(--bookish-paragraph-font-family, serif);
    }
</style>
