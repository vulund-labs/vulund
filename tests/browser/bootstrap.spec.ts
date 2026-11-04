import {test, expect} from '@playwright/test';

test('product frontend and API start', async ({page, request}) => {
  const health = await request.get('http://127.0.0.1:8787/healthz');
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toEqual({status: 'ok', service: 'vulund-api'});
  await page.goto('/');
  await expect(page.getByRole('heading', {name: 'Vulund', exact: true})).toBeVisible();
});

test('header reflects API availability through the Vite proxy', async ({page}) => {
  await page.goto('/');
  await expect(page.getByTestId('header-api')).toHaveText('API available');
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API available · vulund-api v1');
});

test('surfaces a server error status and retries to success', async ({page}) => {
  let healthy = false;
  await page.route('**/api/v1/capabilities', async (route) => {
    if (!healthy) {
      await route.fulfill({status: 503, contentType: 'application/json', body: '{"error":"unavailable"}'});
      return;
    }
    await route.continue();
  });
  await page.goto('/');
  await expect(page.getByTestId('api-error')).toContainText('HTTP 503');

  healthy = true;
  await page.getByRole('button', {name: 'Retry connection'}).click();
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API available · vulund-api v1');
});

test('rejects an unexpected capabilities document on retry', async ({page}) => {
  let bad = true;
  await page.route('**/api/v1/capabilities', async (route) => {
    if (bad) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({schemaVersion: 9, service: 'vulund-api', capabilities: []}),
      });
      return;
    }
    await route.continue();
  });
  await page.goto('/');
  await expect(page.getByTestId('api-error')).toContainText('unexpected capabilities document');
  bad = false;
  await page.getByRole('button', {name: 'Retry connection'}).click();
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API available · vulund-api v1');
});
