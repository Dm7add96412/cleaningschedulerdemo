import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SidePanel } from './SidePanel';

/** Its button disappears when clicked, as "Back to list" and the freed shifts do. */
function Vanishing() {
  const [shown, setShown] = useState(true);
  return shown ? (
    <button type="button" onClick={() => setShown(false)}>
      Vanish
    </button>
  ) : (
    <p>gone</p>
  );
}

function renderPanel() {
  const onClose = vi.fn();
  const view = render(
    <>
      <button type="button">Elsewhere</button>
      <div data-testid="scroller">calendar</div>
      <SidePanel title="Panel" onClose={onClose}>
        <p>Some text</p>
        <Vanishing />
      </SidePanel>
    </>,
  );
  return { onClose, ...view };
}

describe('SidePanel', () => {
  it('closes when the user clicks elsewhere', async () => {
    const { onClose } = renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a click on empty space too', async () => {
    const { onClose } = renderPanel();
    await userEvent.click(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open for clicks inside it', async () => {
    const { onClose } = renderPanel();
    await userEvent.click(screen.getByText('Some text'));
    await userEvent.click(screen.getByRole('dialog', { name: 'Panel' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open when the thing clicked inside it disappears', async () => {
    const { onClose } = renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Vanish' }));
    expect(screen.getByText('gone')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open while a scrollbar elsewhere is used', () => {
    const { onClose } = renderPanel();
    const scroller = screen.getByTestId('scroller');
    // 500 wide with a 17 px scrollbar. jsdom does no layout, so the sizes are given.
    Object.defineProperties(scroller, {
      clientWidth: { value: 483 },
      clientHeight: { value: 300 },
      offsetWidth: { value: 500 },
      offsetHeight: { value: 300 },
    });
    scroller.getBoundingClientRect = () => ({ left: 0, top: 0 }) as DOMRect;

    fireEvent.mouseDown(scroller, { button: 0, clientX: 490, clientY: 100 });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(scroller, { button: 0, clientX: 200, clientY: 100 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores other mouse buttons', () => {
    const { onClose } = renderPanel();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Elsewhere' }), { button: 2 });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stops listening once it is gone', async () => {
    const { onClose, unmount } = renderPanel();
    unmount();
    await userEvent.click(document.body);
    expect(onClose).not.toHaveBeenCalled();
  });
});
