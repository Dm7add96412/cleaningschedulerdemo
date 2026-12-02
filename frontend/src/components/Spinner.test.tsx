import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Spinner } from './Spinner';

describe('Spinner', () => {
  it('is a status named for what is being waited for', () => {
    render(<Spinner label="Loading the calendar" />);
    expect(screen.getByRole('status', { name: 'Loading the calendar' })).toBeInTheDocument();
  });
});
