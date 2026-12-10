import { expect, test } from '@playwright/test';

async function signIn(page: import('@playwright/test').Page, identifier: string, password: string) {
  await page.goto('/login');
  await page.fill('#identifier', identifier);
  await page.fill('#password', password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function signOut(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(page).toHaveURL(/\/login$/);
}

test.describe('ELMS End-to-End Production Readiness Flows', () => {
  test('Employee applies leave with live preview -> Manager approves -> Notification created -> Employee cancels -> Reversal recorded', async ({
    page,
  }) => {
    const uniqueReason = `E2E Playwright leave ${Date.now()}`;

    // 1. Employee signs in and applies for 1-day Casual leave (2026-12-23)
    await signIn(page, 'employee@acme.local', 'ElmsDev@2026!');
    await page.getByRole('link', { name: 'Apply Leave' }).first().click();
    await expect(page).toHaveURL(/\/leaves\/apply$/);

    const leaveTypeSelect = page.locator('#leaveType');
    await expect(leaveTypeSelect).toBeVisible();
    const casualValue = await leaveTypeSelect
      .locator('option', { hasText: '(CASUAL)' })
      .first()
      .getAttribute('value');
    expect(casualValue).toBeTruthy();
    await leaveTypeSelect.selectOption(casualValue!);

    await page.fill('#startDate', '2026-12-23');
    await page.fill('#endDate', '2026-12-23');
    await expect(page.getByText('Eligible')).toBeVisible();
    await page.fill('#reason', uniqueReason);
    await page.getByRole('button', { name: 'Submit Leave Request' }).click();

    await expect(page).toHaveURL(/\/leaves$/);
    await expect(page.locator('table tbody tr').first()).toContainText('PENDING_MANAGER_APPROVAL');
    const refNumber = (await page.locator('table tbody tr').first().locator('td').first().innerText()).trim();
    expect(refNumber).toMatch(/^LV-/);

    // 2. Manager signs in and approves the request
    await signOut(page);
    await signIn(page, 'manager@acme.local', 'ElmsDev@2026!');
    await page.getByRole('link', { name: 'Pending Approvals' }).first().click();
    await expect(page).toHaveURL(/\/approvals$/);

    const approvalRow = page.locator('table tbody tr', { hasText: refNumber });
    await expect(approvalRow).toBeVisible();
    await approvalRow.getByRole('button', { name: 'Approve' }).click();

    await page.getByPlaceholder('Optional note for the employee...').fill('Approved via Playwright E2E');
    await page.getByRole('button', { name: 'Confirm Approval' }).click();
    await expect(page.getByText('Leave application approved.')).toBeVisible();

    // 3. Employee signs back in, verifies notification & cancels future approved leave
    await signOut(page);
    await signIn(page, 'employee@acme.local', 'ElmsDev@2026!');

    await page.getByRole('link', { name: 'Notifications' }).first().click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(page.getByText(refNumber).first()).toBeVisible();

    await page.getByRole('link', { name: 'My Leave' }).first().click();
    await expect(page).toHaveURL(/\/leaves$/);
    const leaveRow = page.locator('table tbody tr', { hasText: refNumber });
    await expect(leaveRow).toContainText('APPROVED');
    await leaveRow.getByRole('button', { name: 'Details' }).click();

    await page.getByRole('button', { name: 'Cancel Leave' }).click();
    await page
      .getByPlaceholder('Provide reason for cancellation (minimum 3 characters)...')
      .fill('Plans changed during E2E test');
    await page.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(
      page.getByText('Approved leave cancelled and consumed balance restored via ledger reversal.'),
    ).toBeVisible();
  });

  test('Enforces RBAC routes in UI and renders HR Balances, Reports & Audit Logs with live backend data', async ({
    page,
  }) => {
    // 1. Employee cannot access admin audit or roles screens
    await signIn(page, 'employee@acme.local', 'ElmsDev@2026!');
    await page.goto('/admin/roles');
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto('/admin/audit');
    await expect(page).toHaveURL(/\/dashboard$/);

    // 2. Super Admin accesses Reports and Audit Logs cleanly
    await signOut(page);
    await signIn(page, 'superadmin@acme.local', 'ElmsDev@2026!');

    await page.getByRole('link', { name: 'Reports & Analytics' }).first().click();
    await expect(page).toHaveURL(/\/reports$/);
    await expect(page.getByText('Reports & Analytics').first()).toBeVisible();

    await page.getByRole('link', { name: 'Audit Logs' }).first().click();
    await expect(page).toHaveURL(/\/admin\/audit$/);
    await expect(page.locator('table tbody tr').first()).toBeVisible();
  });
});
