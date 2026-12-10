# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: landing.spec.ts >> ELMS Public Landing Page >> renders H1, navigates from Sign in to /login, and redirects signed-in user from / to /dashboard
- Location: e2e\landing.spec.ts:11:3

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /\/dashboard$/
Received string:  "http://localhost:5173/login"
Timeout: 10000ms

Call log:
  - Expect "toHaveURL" with timeout 10000ms
    23 × locator resolved to <html lang="en">…</html>
       - unexpected value "http://localhost:5173/login"

```

```yaml
- text: EL ELMS Enterprise Leave Management
- heading "Sign in to ELMS" [level=2]
- paragraph: Use your official email or employee ID.
- text: An unexpected internal error occurred Official Email or Employee ID
- textbox "Official Email or Employee ID":
  - /placeholder: employee@acme.local or EMP-0004
  - text: employee@acme.local
- text: Password
- textbox "Password":
  - /placeholder: ••••••••
  - text: ElmsDev@2026!
- text: Organization Slug (optional)
- textbox "Organization Slug (optional)":
  - /placeholder: acme-enterprise
- button "Sign In"
- link "Forgot password?":
  - /url: /forgot-password
- link "Activate invite":
  - /url: /activate
- link "Self-register":
  - /url: /register
```

# Test source

```ts
  1  | import { expect, test } from '@playwright/test';
  2  | 
  3  | const VIEWPORTS = [
  4  |   { name: 'mobile-360', width: 360, height: 800 },
  5  |   { name: 'tablet-768', width: 768, height: 1024 },
  6  |   { name: 'laptop-1024', width: 1024, height: 768 },
  7  |   { name: 'desktop-1440', width: 1440, height: 900 },
  8  | ];
  9  | 
  10 | test.describe('ELMS Public Landing Page', () => {
  11 |   test('renders H1, navigates from Sign in to /login, and redirects signed-in user from / to /dashboard', async ({
  12 |     page,
  13 |   }) => {
  14 |     await page.goto('/');
  15 | 
  16 |     const heading = page.getByRole('heading', {
  17 |       level: 1,
  18 |       name: 'Leave management that runs itself - and stays transparent',
  19 |     });
  20 |     await expect(heading).toBeVisible();
  21 | 
  22 |     await expect(page.getByRole('heading', { name: /ready to simplify leave management/i })).toBeVisible();
  23 | 
  24 |     await page.getByRole('link', { name: 'Sign in' }).first().click();
  25 |     await expect(page).toHaveURL(/\/login$/);
  26 |     await expect(page.getByText('Sign in to ELMS')).toBeVisible();
  27 | 
  28 |     await page.fill('#identifier', 'employee@acme.local');
  29 |     await page.fill('#password', 'ElmsDev@2026!');
  30 |     await page.getByRole('button', { name: 'Sign In' }).click();
> 31 |     await expect(page).toHaveURL(/\/dashboard$/);
     |                        ^ Error: expect(page).toHaveURL(expected) failed
  32 | 
  33 |     await page.goto('/');
  34 |     await expect(page).toHaveURL(/\/dashboard$/);
  35 |   });
  36 | 
  37 |   for (const vp of VIEWPORTS) {
  38 |     test(`has no horizontal scroll at ${vp.name} (${vp.width}px)`, async ({ page }) => {
  39 |       await page.setViewportSize({ width: vp.width, height: vp.height });
  40 |       await page.goto('/');
  41 |       await expect(
  42 |         page.getByRole('heading', {
  43 |           level: 1,
  44 |           name: 'Leave management that runs itself - and stays transparent',
  45 |         }),
  46 |       ).toBeVisible();
  47 | 
  48 |       // Scroll to bottom to trigger lazy sections and reveal animations
  49 |       await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  50 |       await expect(page.locator('footer')).toBeVisible();
  51 | 
  52 |       const overflow = await page.evaluate(() => ({
  53 |         scrollWidth: document.documentElement.scrollWidth,
  54 |         innerWidth: window.innerWidth,
  55 |       }));
  56 |       expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
  57 |     });
  58 |   }
  59 | });
  60 | 
```