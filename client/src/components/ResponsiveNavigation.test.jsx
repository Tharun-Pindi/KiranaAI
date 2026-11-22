import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import ResponsiveNavigation from './ResponsiveNavigation.jsx';

const items = [
  { to: '/inventory', label: 'Inventory' },
  { to: '/sales', label: 'Sales', active: true },
];

function renderNavigation() {
  return render(
    <MemoryRouter>
      <ResponsiveNavigation items={items} />
    </MemoryRouter>,
  );
}

describe('ResponsiveNavigation', () => {
  it('opens the mobile menu and closes it when a link is activated', () => {
    renderNavigation();

    const toggle = screen.getByRole('button', { name: 'Open navigation menu' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAccessibleName('Close navigation menu');
    expect(toggle).toHaveAttribute(
      'aria-controls',
      screen.getByRole('navigation', { name: 'Primary navigation' }).id,
    );

    fireEvent.click(screen.getByRole('link', { name: 'Inventory' }));

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on Escape and returns focus to the toggle', () => {
    renderNavigation();

    const toggle = screen.getByRole('button', { name: 'Open navigation menu' });
    fireEvent.click(toggle);
    screen.getByRole('link', { name: 'Inventory' }).focus();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('preserves desktop navigation and active-link styling', () => {
    renderNavigation();

    const toggle = screen.getByRole('button', { name: 'Open navigation menu' });
    const navigation = screen.getByRole('navigation', {
      name: 'Primary navigation',
    });
    const activeLink = screen.getByRole('link', { name: 'Sales' });

    expect(toggle).toHaveClass('md:hidden');
    expect(navigation).toHaveClass('md:flex');
    expect(activeLink).toHaveAttribute('aria-current', 'page');
    expect(activeLink).toHaveClass('md:w-auto');
  });
});
