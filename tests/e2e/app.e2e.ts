import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_MODULE_CATALOG } from '../../src/modules/registry.ts';
import type { LoginResponse, MemberSummary } from '../../src/types/api.ts';

// These are isolated browser smoke tests with mocked API responses. They do
// not use a real Lienor account, PostgreSQL, Matrix, or family data.
const member: MemberSummary = {
  id: '00000000-0000-0000-0000-000000000001',
  username: 'alice-test',
  first_name: 'Alice',
  last_name: 'Test',
  display_name: 'Alice Test',
  role: 'member',
  status: 'active',
  matrix_user_id: null,
  matrix_provision_status: 'not_provisioned',
  matrix_provision_error: null,
  avatar_url: null,
  bio: null,
  birth_date: null,
  privacy_preferences: {
    show_birth_date: false,
    show_bio: false,
    visible_to_guests: false,
  },
  mfa_enabled: false,
  joined_at: '2026-01-01T00:00:00Z',
  suspended_at: null,
};

function loginResponse(permissions: string[]): LoginResponse {
  return {
    mfa_required: false,
    challenge_token: null,
    access_token: 'playwright-mock-token',
    expires_at: '2026-12-31T23:59:59Z',
    member,
    permissions,
    matrix_warning: null,
  };
}

async function mockApi(
  page: Page,
  options: { permissions?: string[]; albumsEnabled?: boolean } = {},
): Promise<void> {
  const catalog = DEFAULT_MODULE_CATALOG.map((module) =>
    module.id === 'albums'
      ? { ...module, enabled: options.albumsEnabled ?? true }
      : module,
  );
  await page.route('**/api/v1/modules', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(catalog),
    });
  });
  await page.route('**/api/v1/auth/login', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(loginResponse(options.permissions ?? [])),
    });
  });
  await page.route('**/api/v1/albums', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fulfill({ status: 405, body: 'Method not allowed' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });
}

async function submitMockLogin(page: Page): Promise<void> {
  await page.locator('#login-username').fill('alice-test');
  await page.locator('#login-password').fill('mock-password-not-a-secret');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
}

test.describe('React route smoke — mocked API, not a real backend', () => {
  test('public home, login and unknown routes render', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Un lieu calme et privé pour rester proches.' }),
    ).toBeVisible();

    await page.goto('/connexion');
    await expect(page.getByRole('heading', { name: 'Connexion', exact: true })).toBeVisible();

    await page.goto('/route-inexistante');
    await expect(page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible();
  });

  test('anonymous protected routes redirect to login', async ({ page }) => {
    await mockApi(page);
    for (const path of ['/messages', '/profil', '/admin']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/connexion$/);
      await expect(page.getByRole('heading', { name: 'Connexion', exact: true })).toBeVisible();
    }
  });

  test('login returns to the originally requested profile', async ({ page }) => {
    await mockApi(page);
    await page.goto('/profil');
    await expect(page).toHaveURL(/\/connexion$/);
    await submitMockLogin(page);
    await expect(page).toHaveURL(/\/profil$/);
    await expect(page.getByText('Mon compte', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Alice Test' })).toBeVisible();
  });

  test('an authenticated user without admin permission receives 403 UI', async ({ page }) => {
    await mockApi(page, { permissions: [] });
    await page.goto('/admin');
    await submitMockLogin(page);
    await expect(page.getByRole('heading', { name: 'Accès réservé' })).toBeVisible();
  });

  test('a disabled module is blocked after authentication', async ({ page }) => {
    await mockApi(page, { permissions: ['albums:read'], albumsEnabled: false });
    await page.goto('/albums');
    await submitMockLogin(page);
    await expect(page.getByRole('heading', { name: 'Module désactivé' })).toBeVisible();
  });

  test('an enabled module renders with an isolated empty album fixture', async ({ page }) => {
    await mockApi(page, { permissions: ['albums:read'], albumsEnabled: true });
    await page.goto('/albums');
    await submitMockLogin(page);
    await expect(page.getByRole('heading', { name: 'Albums et souvenirs' })).toBeVisible();
  });
});
