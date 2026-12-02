import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { employees } from '../test/fixtures';
import { EmployeeFilter } from './EmployeeFilter';

const show = (chosen: number[]) => {
  const onChange = vi.fn();
  render(<EmployeeFilter employees={employees} chosen={chosen} onChange={onChange} />);
  return { onChange, button: screen.getByRole('button', { name: /^Employees/ }) };
};

describe('EmployeeFilter', () => {
  it('says whom it shows', () => {
    expect(show([]).button).toHaveTextContent('All employees');
  });

  it('names one chosen person', () => {
    expect(show([3]).button).toHaveTextContent('Mikko Virtanen');
  });

  it('counts several chosen people', () => {
    expect(show([2, 4]).button).toHaveTextContent('2 employees');
  });

  it('adds and removes people with checkboxes', async () => {
    const { onChange, button } = show([2]);
    await userEvent.click(button);
    const menu = screen.getByRole('dialog', { name: 'Employees' });
    expect(within(menu).getByRole('checkbox', { name: 'Anna Korhonen' })).toBeChecked();

    await userEvent.click(within(menu).getByRole('checkbox', { name: 'Sanna Heikkinen' }));
    expect(onChange).toHaveBeenLastCalledWith([2, 4]);

    await userEvent.click(within(menu).getByRole('checkbox', { name: 'Anna Korhonen' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('clears the choice', async () => {
    const { onChange, button } = show([2, 3]);
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('button', { name: 'Show everyone' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('closes on Escape', async () => {
    const { button } = show([]);
    await userEvent.click(button);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Employees' })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('keeps its Escape from closing other panels too', async () => {
    const other = vi.fn();
    document.addEventListener('keydown', other);
    const { button } = show([]);
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Anna Korhonen' }));
    await userEvent.keyboard('{Escape}');
    document.removeEventListener('keydown', other);
    expect(screen.queryByRole('dialog', { name: 'Employees' })).not.toBeInTheDocument();
    expect(other).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'Escape' }));
  });

  it('is not announced as a pressed toggle', () => {
    expect(show([2]).button).not.toHaveAttribute('aria-pressed');
  });
});
