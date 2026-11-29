import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import UnsavedHarness from './UnsavedHarness.svelte';

const changes = {
    chapters: [
        { title: 'One', text: 'First unsaved text.' },
        { title: 'Two', text: 'Second unsaved text.' },
    ],
};

test('nothing shows when everything saved', () => {
    const screen = render(UnsavedHarness, {
        props: { changes: undefined, reload: () => undefined },
    });
    expect(screen.queryByRole('alert')).toBeNull();
});

test('copy puts every unsaved chapter on the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true,
    });
    const screen = render(UnsavedHarness, {
        props: { changes, reload: () => undefined },
    });
    expect(screen.getByRole('alert').textContent).toContain(
        'couldn’t be saved',
    );
    await fireEvent.mouseDown(screen.getByLabelText('copy unsaved text'));
    await tick();
    expect(writeText).toHaveBeenCalledWith(
        'One\n\nFirst unsaved text.\n\n\nTwo\n\nSecond unsaved text.',
    );
    expect(screen.getByLabelText('copy unsaved text').textContent).toBe(
        'copied',
    );
});

test('if the clipboard is refused, the text is offered to select', async () => {
    Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('denied')) },
        configurable: true,
    });
    const screen = render(UnsavedHarness, {
        props: { changes, reload: () => undefined },
    });
    await fireEvent.mouseDown(screen.getByLabelText('copy unsaved text'));
    await tick();
    await tick();
    expect(
        (screen.getByLabelText('Unsaved text') as HTMLTextAreaElement).value,
    ).toContain('Second unsaved text.');
});

test('discard reloads', async () => {
    const reload = vi.fn();
    const screen = render(UnsavedHarness, { props: { changes, reload } });
    await fireEvent.mouseDown(
        screen.getByLabelText('discard unsaved changes and reload'),
    );
    expect(reload).toHaveBeenCalled();
});
