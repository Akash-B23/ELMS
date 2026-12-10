import '@testing-library/jest-dom/vitest';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Header } from '../Header';
import { Hero } from '../Hero';
import { Roles } from '../Roles';
import { Faq } from '../Faq';
import { CtaBand } from '../CtaBand';
import { LandingPage } from '../LandingPage';
import { DEMO_MAILTO_HREF, FAQ_ITEMS, ROLE_TABS } from '../landingData';

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('Landing Page Components', () => {
  it('opens and closes the mobile header menu via button and Escape key', async () => {
    const user = userEvent.setup();
    renderWithRouter(<Header />);

    const toggleButton = screen.getByRole('button', { name: /open navigation menu/i });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: /mobile navigation/i })).not.toBeInTheDocument();

    await user.click(toggleButton);
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: /mobile navigation/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: /mobile navigation/i })).not.toBeInTheDocument();
  });

  it('switches role tabs using ArrowRight, ArrowLeft, End, and Home keys', async () => {
    const user = userEvent.setup();
    render(<Roles />);

    const employeeTab = screen.getByRole('tab', { name: 'Employee' });
    const managerTab = screen.getByRole('tab', { name: 'Manager' });
    const superAdminTab = screen.getByRole('tab', { name: 'Super Admin' });

    expect(employeeTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(ROLE_TABS[0]!.roleTitle)).toBeInTheDocument();

    employeeTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(managerTab).toHaveAttribute('aria-selected', 'true');
    expect(managerTab).toHaveFocus();
    expect(screen.getByText(ROLE_TABS[1]!.roleTitle)).toBeInTheDocument();

    await user.keyboard('{End}');
    expect(superAdminTab).toHaveAttribute('aria-selected', 'true');
    expect(superAdminTab).toHaveFocus();
    expect(screen.getByText(ROLE_TABS[3]!.roleTitle)).toBeInTheDocument();

    await user.keyboard('{Home}');
    expect(employeeTab).toHaveAttribute('aria-selected', 'true');
    expect(employeeTab).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(superAdminTab).toHaveAttribute('aria-selected', 'true');
  });

  it('expands and collapses FAQ accordion items with proper aria-expanded state', async () => {
    const user = userEvent.setup();
    render(<Faq />);

    const firstButton = screen.getByRole('button', { name: FAQ_ITEMS[0]!.question });
    const secondButton = screen.getByRole('button', { name: FAQ_ITEMS[1]!.question });

    expect(firstButton).toHaveAttribute('aria-expanded', 'true');
    expect(secondButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(FAQ_ITEMS[0]!.answer)).toBeVisible();
    expect(screen.getByText(FAQ_ITEMS[1]!.answer)).not.toBeVisible();

    await user.click(secondButton);
    expect(firstButton).toHaveAttribute('aria-expanded', 'false');
    expect(secondButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(FAQ_ITEMS[1]!.answer)).toBeVisible();

    await user.click(secondButton);
    expect(secondButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(FAQ_ITEMS[1]!.answer)).not.toBeVisible();
  });

  it('renders Header, Hero, and CTA Band links with exact /login and mailto hrefs', () => {
    renderWithRouter(
      <>
        <Header />
        <Hero />
        <CtaBand />
      </>,
    );

    const signInLinks = screen.getAllByRole('link', { name: 'Sign in' });
    expect(signInLinks).toHaveLength(3);
    for (const link of signInLinks) {
      expect(link).toHaveAttribute('href', '/login');
    }

    const demoLinks = screen.getAllByRole('link', { name: /request a demo/i });
    expect(demoLinks).toHaveLength(3);
    for (const link of demoLinks) {
      expect(link).toHaveAttribute('href', DEMO_MAILTO_HREF);
    }
  });

  it('renders full LandingPage landmarks and single H1 after lazy sections resolve', async () => {
    renderWithRouter(<LandingPage />);

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Leave management that runs itself - and stays transparent',
      }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: /ready to simplify leave management/i })).toBeInTheDocument();
      expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    });
  });
});
