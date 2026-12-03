import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { locations } from '../test/fixtures';
import { LocationFilter } from './LocationFilter';

const show = (chosen: number[]) => {
  const onChange = vi.fn();
  render(<LocationFilter locations={locations} chosen={chosen} onChange={onChange} />);
  return { onChange, button: screen.getByRole('button', { name: /^Locations/ }) };
};

describe('LocationFilter', () => {
  it('says which locations it shows', () => {
    expect(show([]).button).toHaveTextContent('All locations');
  });

  it('names one chosen location', () => {
    expect(show([2]).button).toHaveTextContent('Valkea');
  });

  it('counts several chosen locations', () => {
    expect(show([1, 2]).button).toHaveTextContent('2 locations');
  });

  it('adds locations with checkboxes, and clears the choice', async () => {
    const { onChange, button } = show([2]);
    await userEvent.click(button);
    const menu = screen.getByRole('dialog', { name: 'Locations' });
    await userEvent.click(within(menu).getByRole('checkbox', { name: 'City Hall' }));
    expect(onChange).toHaveBeenLastCalledWith([1, 2]);

    await userEvent.click(within(menu).getByRole('button', { name: 'Show all locations' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
