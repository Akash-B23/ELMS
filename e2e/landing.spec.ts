import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'mobile-360', width: 360, height: 800 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
];

test.describe('ELMS Public Landing Page', () => {
  test('renders H1, navigates from Sign in to /login, and redirects signed-in user from / to /dashboard', async ({
    page,
  }) => {
    await page.goto('/');

    const heading = page.getByRole('heading', {
      level: 1,
      name: 'Leave management that runs itself - and stays transparent',
    });
    await expect(heading).toBeVisible();

    await expect(page.getByRole('heading', { name: /ready to simplify leave management/i })).toBeVisible();

    await page.getByRole('link', { name: 'Sign in' }).first().click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Sign in to ELMS')).toBeVisible();

    await page.fill('#identifier', 'employee@acme.local');
    await page.fill('#password', 'ElmsDev@2026!');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto('/');
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  for (const vp of VIEWPORTS) {
    test(`has no horizontal scroll at ${vp.name} (${vp.width}px)`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'Leave management that runs itself - and stays transparent',
        }),
      ).toBeVisible();

      // Scroll to bottom to trigger lazy sections and reveal animations
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(page.locator('footer')).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    });
  }
});
