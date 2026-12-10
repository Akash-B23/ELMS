# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: elms.spec.ts >> ELMS End-to-End Production Readiness Flows >> Employee applies leave with live preview -> Manager approves -> Notification created -> Employee cancels -> Reversal recorded
- Location: e2e\elms.spec.ts:17:3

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
  1   | import { expect, test } from '@playwright/test';
  2   | 
  3   | async function signIn(page: import('@playwright/test').Page, identifier: string, password: string) {
  4   |   await page.goto('/login');
  5   |   await page.fill('#identifier', identifier);
  6   |   await page.fill('#password', password);
  7   |   await page.getByRole('button', { name: 'Sign In' }).click();
> 8   |   await expect(page).toHaveURL(/\/dashboard$/);
      |                      ^ Error: expect(page).toHaveURL(expected) failed
  9   | }
  10  | 
  11  | async function signOut(page: import('@playwright/test').Page) {
  12  |   await page.getByRole('button', { name: 'Sign out' }).first().click();
  13  |   await expect(page).toHaveURL(/\/login$/);
  14  | }
  15  | 
  16  | test.describe('ELMS End-to-End Production Readiness Flows', () => {
  17  |   test('Employee applies leave with live preview -> Manager approves -> Notification created -> Employee cancels -> Reversal recorded', async ({
  18  |     page,
  19  |   }) => {
  20  |     const uniqueReason = `E2E Playwright leave ${Date.now()}`;
  21  | 
  22  |     // 1. Employee signs in and applies for 1-day Casual leave (2026-12-23)
  23  |     await signIn(page, 'employee@acme.local', 'ElmsDev@2026!');
  24  |     await page.getByRole('link', { name: 'Apply Leave' }).first().click();
  25  |     await expect(page).toHaveURL(/\/leaves\/apply$/);
  26  | 
  27  |     const leaveTypeSelect = page.locator('#leaveType');
  28  |     await expect(leaveTypeSelect).toBeVisible();
  29  |     const casualValue = await leaveTypeSelect
  30  |       .locator('option', { hasText: '(CASUAL)' })
  31  |       .first()
  32  |       .getAttribute('value');
  33  |     expect(casualValue).toBeTruthy();
  34  |     await leaveTypeSelect.selectOption(casualValue!);
  35  | 
  36  |     await page.fill('#startDate', '2026-12-23');
  37  |     await page.fill('#endDate', '2026-12-23');
  38  |     await expect(page.getByText('Eligible')).toBeVisible();
  39  |     await page.fill('#reason', uniqueReason);
  40  |     await page.getByRole('button', { name: 'Submit Leave Request' }).click();
  41  | 
  42  |     await expect(page).toHaveURL(/\/leaves$/);
  43  |     await expect(page.locator('table tbody tr').first()).toContainText('PENDING_MANAGER_APPROVAL');
  44  |     const refNumber = (await page.locator('table tbody tr').first().locator('td').first().innerText()).trim();
  45  |     expect(refNumber).toMatch(/^LV-/);
  46  | 
  47  |     // 2. Manager signs in and approves the request
  48  |     await signOut(page);
  49  |     await signIn(page, 'manager@acme.local', 'ElmsDev@2026!');
  50  |     await page.getByRole('link', { name: 'Pending Approvals' }).first().click();
  51  |     await expect(page).toHaveURL(/\/approvals$/);
  52  | 
  53  |     const approvalRow = page.locator('table tbody tr', { hasText: refNumber });
  54  |     await expect(approvalRow).toBeVisible();
  55  |     await approvalRow.getByRole('button', { name: 'Approve' }).click();
  56  | 
  57  |     await page.getByPlaceholder('Optional note for the employee...').fill('Approved via Playwright E2E');
  58  |     await page.getByRole('button', { name: 'Confirm Approval' }).click();
  59  |     await expect(page.getByText('Leave application approved.')).toBeVisible();
  60  | 
  61  |     // 3. Employee signs back in, verifies notification & cancels future approved leave
  62  |     await signOut(page);
  63  |     await signIn(page, 'employee@acme.local', 'ElmsDev@2026!');
  64  | 
  65  |     await page.getByRole('link', { name: 'Notifications' }).first().click();
  66  |     await expect(page).toHaveURL(/\/notifications$/);
  67  |     await expect(page.getByText(refNumber).first()).toBeVisible();
  68  | 
  69  |     await page.getByRole('link', { name: 'My Leave' }).first().click();
  70  |     await expect(page).toHaveURL(/\/leaves$/);
  71  |     const leaveRow = page.locator('table tbody tr', { hasText: refNumber });
  72  |     await expect(leaveRow).toContainText('APPROVED');
  73  |     await leaveRow.getByRole('button', { name: 'Details' }).click();
  74  | 
  75  |     await page.getByRole('button', { name: 'Cancel Leave' }).click();
  76  |     await page
  77  |       .getByPlaceholder('Provide reason for cancellation (minimum 3 characters)...')
  78  |       .fill('Plans changed during E2E test');
  79  |     await page.getByRole('button', { name: 'Confirm Cancellation' }).click();
  80  |     await expect(
  81  |       page.getByText('Approved leave cancelled and consumed balance restored via ledger reversal.'),
  82  |     ).toBeVisible();
  83  |   });
  84  | 
  85  |   test('Enforces RBAC routes in UI and renders HR Balances, Reports & Audit Logs with live backend data', async ({
  86  |     page,
  87  |   }) => {
  88  |     // 1. Employee cannot access admin audit or roles screens
  89  |     await signIn(page, 'employee@acme.local', 'ElmsDev@2026!');
  90  |     await page.goto('/admin/roles');
  91  |     await expect(page).toHaveURL(/\/dashboard$/);
  92  |     await page.goto('/admin/audit');
  93  |     await expect(page).toHaveURL(/\/dashboard$/);
  94  | 
  95  |     // 2. Super Admin accesses Reports and Audit Logs cleanly
  96  |     await signOut(page);
  97  |     await signIn(page, 'superadmin@acme.local', 'ElmsDev@2026!');
  98  | 
  99  |     await page.getByRole('link', { name: 'Reports & Analytics' }).first().click();
  100 |     await expect(page).toHaveURL(/\/reports$/);
  101 |     await expect(page.getByText('Reports & Analytics').first()).toBeVisible();
  102 | 
  103 |     await page.getByRole('link', { name: 'Audit Logs' }).first().click();
  104 |     await expect(page).toHaveURL(/\/admin\/audit$/);
  105 |     await expect(page.locator('table tbody tr').first()).toBeVisible();
  106 |   });
  107 | });
  108 | 
```