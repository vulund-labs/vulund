import {test, expect, type Page} from '@playwright/test';

const PART_NAMES = [
  'Carrier plate',
  'Ring gear',
  'Sun gear',
  'Planet gear 1',
  'Planet pin 1',
  'Planet gear 2',
  'Planet pin 2',
  'Planet gear 3',
  'Planet pin 3',
];

declare global {
  interface Window {
    __vulundViewer?: {
      screenPointFor: (partId: string) => {x: number; y: number} | null;
      pickAt: (x: number, y: number) => string | null;
      camera: () => {yaw: number; pitch: number; distance: number; target: [number, number, number]};
    };
  }
}

async function openWorkspace(page: Page) {
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('assembly-canvas')).toBeVisible();
  // Wait for the demo mesh to load and the viewer hook to be installed.
  await expect
    .poll(async () => page.evaluate(() => Boolean(window.__vulundViewer)), {timeout: 20_000})
    .toBe(true);
  await expect(page.getByTestId('viewer-error')).toHaveCount(0);
}

/** Clicks the real projected centre of a part on the WebGL canvas. */
async function clickPartOnCanvas(page: Page, partId: string) {
  const point = await page.evaluate((id) => window.__vulundViewer!.screenPointFor(id), partId);
  expect(point, `expected ${partId} to be projectable`).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
}

async function expectSharedSelection(page: Page, partName: string) {
  await expect(page.getByTestId('selection-name')).toHaveText(partName);
  await expect(page.getByTestId('viewer-selection')).toContainText(partName);
  const row = page.locator(`[data-testid="parts-list-row-${slug(partName)}"]`);
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  // Match the leaf part row exactly; group rows share the same words.
  const treeItem = page.locator(`li[role="treeitem"]:has(#assembly-node-${slug(partName)})`);
  await expect(treeItem).toHaveAttribute('aria-selected', 'true');
}

function slug(partName: string) {
  return partName.toLowerCase().replace(/\s+/g, '-');
}

test('loads the demo assembly and exposes all nine independently selectable components', async ({page}) => {
  await openWorkspace(page);
  const tree = page.getByRole('tree', {name: 'Assembly component tree'});
  await expect(tree.getByRole('treeitem')).toHaveCount(15); // 9 parts + 5 groups + assembly
  await expect(page.locator('[data-testid^="viewport-part-"]')).toHaveCount(9);
  const list = page.getByRole('table');
  await expect(list.locator('tbody tr')).toHaveCount(9);
  for (const name of PART_NAMES) {
    await expect(page.getByTestId(`parts-list-row-${slug(name)}`)).toBeVisible();
  }
  // The asset is really rendered: a screenshot of the canvas has non-background pixels.
  const brightness = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    const gl = canvas.getContext('webgl')!;
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let nonBackground = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.abs(pixels[i] - 241) > 6 || Math.abs(pixels[i + 1] - 239) > 6 || Math.abs(pixels[i + 2] - 231) > 6) {
        nonBackground += 1;
      }
    }
    return nonBackground / (canvas.width * canvas.height);
  });
  expect(brightness).toBeGreaterThan(0.02);
});

test('canvas picking drives tree, parts list and contextual outputs', async ({page}) => {
  await openWorkspace(page);
  await clickPartOnCanvas(page, 'sun-gear');
  await expectSharedSelection(page, 'Sun gear');
  await expect(page.getByTestId('selection-id')).toHaveText('sun-gear');

  // A different planet instance is independently addressable on the canvas.
  await clickPartOnCanvas(page, 'planet-gear-2');
  await expectSharedSelection(page, 'Planet gear 2');
  await expect(page.getByTestId('selection-id')).toHaveText('planet-gear-2');
  await expect(page.locator('[data-testid^="parts-list-row-"]')).toHaveCount(9);
  await expect(page.locator('[aria-pressed="true"][data-testid^="parts-list-row-"]')).toHaveCount(1);

  // Repeated instances: the other two planets are separate rows and separate picks.
  await expect(page.getByTestId('parts-list-row-planet-gear-1')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('parts-list-row-planet-gear-3')).toHaveAttribute('aria-pressed', 'false');
});

test('parts list and tree clicks also drive the shared selection', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('parts-list-row-ring-gear').click();
  await expectSharedSelection(page, 'Ring gear');

  await page.locator('#assembly-node-planet-pin-3').click();
  await expectSharedSelection(page, 'Planet pin 3');
  await expect(page.getByTestId('selection-id')).toHaveText('planet-pin-3');
});

test('selection survives mode switching and explosion is reversible', async ({page}) => {
  await openWorkspace(page);
  await clickPartOnCanvas(page, 'planet-gear-1');
  await expectSharedSelection(page, 'Planet gear 1');
  const cameraBefore = await page.evaluate(() => window.__vulundViewer!.camera());

  await page.getByTestId('mode-exploded').click();
  await expect(page.getByTestId('mode-exploded')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('mode-note')).toContainText('Exploded view');
  await expectSharedSelection(page, 'Planet gear 1');
  const cameraAfter = await page.evaluate(() => window.__vulundViewer!.camera());
  expect(cameraAfter).toEqual(cameraBefore);

  await page.getByTestId('explode-slider').fill('90');
  await expect(page.getByTestId('explode-value')).toHaveText('90%');
  await page.getByTestId('reset-explosion').click();
  await expect(page.getByTestId('explode-slider')).toHaveValue('0');
  await expect(page.getByTestId('explode-value')).toHaveText('0%');

  // Explosion 0 must restore the exact rest transforms: pick still resolves.
  const restPoint = await page.evaluate(() => window.__vulundViewer!.screenPointFor('planet-gear-1'));
  expect(restPoint).not.toBeNull();

  await page.getByTestId('mode-assembled').click();
  await expect(page.getByTestId('mode-assembled')).toHaveAttribute('aria-pressed', 'true');
  await expectSharedSelection(page, 'Planet gear 1');

  await page.getByTestId('mode-list').click();
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(9);
  await expectSharedSelection(page, 'Planet gear 1');
});

test('isolate and visibility hide and restore component instances', async ({page}) => {
  await openWorkspace(page);
  await clickPartOnCanvas(page, 'sun-gear');
  await expectSharedSelection(page, 'Sun gear');

  // Isolate from the tree: everything else leaves the viewport mirror.
  const tree = page.getByRole('tree', {name: 'Assembly component tree'});
  await tree.getByRole('button', {name: 'Isolate Sun gear'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('1 of 9 parts visible');
  await expect(page.getByTestId('selection-visibility')).toHaveText('Isolated');
  await expect(page.getByTestId('viewport-part-sun-gear')).toBeVisible();
  await expect(page.locator('[data-testid^="viewport-part-"]')).toHaveCount(1);

  // Stop isolating restores every part (tree and right panel both offer it).
  await tree.getByRole('button', {name: 'Stop isolating Sun gear'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('9 of 9 parts visible');
  await expect(page.locator('[data-testid^="viewport-part-"]')).toHaveCount(9);

  // Hide one repeated instance; the other planets stay visible.
  await tree.getByRole('button', {name: 'Hide Planet gear 2'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('8 of 9 parts visible');
  await expect(page.getByTestId('parts-list-state-planet-gear-2')).toHaveText('Hidden');
  await expect(page.getByTestId('parts-list-state-planet-gear-1')).toHaveText('Visible');
  await expect(page.getByTestId('viewport-part-planet-gear-2')).toHaveCount(0);
  await expect(page.getByTestId('viewport-part-planet-gear-1')).toBeVisible();

  // Show it again from the parts list row.
  await page.getByRole('row', {name: /Planet gear 2/}).getByRole('button', {name: 'Show Planet gear 2'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('9 of 9 parts visible');
  await expect(page.getByTestId('parts-list-state-planet-gear-2')).toHaveText('Visible');
});

test('Show during isolation reveals a part instead of silently hiding it', async ({page}) => {
  await openWorkspace(page);
  const tree = page.getByRole('tree', {name: 'Assembly component tree'});
  await page.locator('#assembly-node-sun-gear').click();
  await tree.getByRole('button', {name: 'Isolate Sun gear'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('1 of 9 parts visible');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Hidden by isolation');

  // Show Ring gear while Sun gear is isolated must actually reveal it.
  await page.getByRole('row', {name: /Ring gear/}).getByRole('button', {name: 'Show Ring gear'}).click();
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Visible');
  await expect(page.getByTestId('viewport-part-ring-gear')).toBeVisible();
  await expect(page.getByTestId('viewer-selection')).toContainText('9 of 9 parts visible');

  // And a hidden part can be shown again from the list.
  await tree.getByRole('button', {name: 'Hide Planet pin 1'}).click();
  await expect(page.getByTestId('parts-list-state-planet-pin-1')).toHaveText('Hidden');
  await page.getByRole('row', {name: /Planet pin 1/}).getByRole('button', {name: 'Show Planet pin 1'}).click();
  await expect(page.getByTestId('parts-list-state-planet-pin-1')).toHaveText('Visible');
});

test('arrow keys traverse group boundaries upward and leftward', async ({page}) => {
  await openWorkspace(page);
  await page.locator('#assembly-node-carrier-plate').click();
  await expect(page.getByTestId('selection-name')).toHaveText('Carrier plate');

  // ArrowUp lands on the "Carrier plate" group without losing focus there.
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#assembly-node-group-carrier')).toBeFocused();
  // A second ArrowUp must leave that group instead of sticking on it.
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#assembly-node-asm-planetary')).toBeFocused();
  await expect(page.getByTestId('selection-assembly')).toBeVisible();

  // From a part, ArrowLeft reaches its group, then the assembly.
  await page.locator('#assembly-node-planet-pin-1').click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#assembly-node-group-pins')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#assembly-node-asm-planetary')).toBeFocused();

  // The roving tab stop stays single.
  await expect(page.locator('.tree-item[tabindex="0"]')).toHaveCount(1);
});

test('row visibility and isolate buttons activate with Enter and Space', async ({page}) => {
  await openWorkspace(page);
  const tree = page.getByRole('tree', {name: 'Assembly component tree'});
  await page.locator('#assembly-node-ring-gear').click();
  await expectSharedSelection(page, 'Ring gear');

  // Enter on the row's Hide button must hide the part, not just re-select it.
  const hide = tree.getByRole('button', {name: 'Hide Ring gear'});
  await hide.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Hidden');
  await expect(page.getByTestId('viewport-part-ring-gear')).toHaveCount(0);
  await expectSharedSelection(page, 'Ring gear');

  // Space on the Isolate button isolates the part.
  const show = tree.getByRole('button', {name: 'Show Ring gear'});
  await show.focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Visible');

  const isolate = tree.getByRole('button', {name: 'Isolate Ring gear'});
  await isolate.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('viewer-selection')).toContainText('1 of 9 parts visible');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Isolated');
});

test('an idle viewer stops requesting animation frames', async ({page}) => {
  await openWorkspace(page);
  await page.waitForTimeout(400);
  const frames = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let count = 0;
        const original = window.requestAnimationFrame.bind(window);
        const counted = (callback: FrameRequestCallback) => {
          count += 1;
          return original(callback);
        };
        window.requestAnimationFrame = counted;
        setTimeout(() => {
          window.requestAnimationFrame = original;
          resolve(count);
        }, 500);
      }),
  );
  expect(frames).toBe(0);
});

test('keyboard navigation selects assembly nodes and the chat dock collapses', async ({page}) => {
  await openWorkspace(page);
  const tree = page.getByRole('tree', {name: 'Assembly component tree'});
  await page.locator('#assembly-node-ring-gear').focus();
  await page.keyboard.press('End');
  await expectSharedSelection(page, 'Planet pin 3');
  await page.keyboard.press('Home');
  await expect(page.getByTestId('selection-assembly')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('selection-name')).toHaveText('Carrier plate');

  const chat = page.getByTestId('chat-toggle');
  await expect(chat).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('chat-context')).toContainText('Selected component: Carrier plate');
  await chat.click();
  await expect(chat).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', {name: /Which components drive the ring gear/})).toBeHidden();
  await chat.click();
  await expect(page.getByRole('button', {name: /Which components drive the ring gear/})).toBeVisible();
  await expect(page.getByRole('button', {name: /Which components drive the ring gear/})).toBeDisabled();
});

test('states planned capabilities honestly and recovers from API failure', async ({page, request}) => {
  const apiResponse = await request.get('http://127.0.0.1:8787/api/v1/capabilities');
  expect(apiResponse.status()).toBe(200);
  expect(await apiResponse.json()).toMatchObject({
    schemaVersion: 1,
    service: 'vulund-api',
    capabilities: [
      {id: 'step-analysis', state: 'planned'},
      {id: 'dxf-analysis', state: 'planned'},
      {id: 'quoting', state: 'planned'},
      {id: 'nesting', state: 'planned'},
      {id: 'exports', state: 'planned'},
    ],
  });

  let failApi = true;
  await page.route('**/api/v1/capabilities', async (route) => {
    if (failApi) {
      await route.abort('connectionrefused');
      return;
    }
    await route.continue();
  });
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API unavailable');
  await expect(page.getByTestId('header-api')).toHaveText('API unavailable');
  const error = page.getByTestId('api-error');
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(error).toContainText('could not be reached');

  failApi = false;
  await page.getByRole('button', {name: 'Retry connection'}).click();
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API available · vulund-api v1');
  await expect(page.getByTestId('header-api')).toHaveText('API available');
  await expect(page.getByRole('list', {name: 'Planned capabilities'}).getByRole('listitem')).toHaveCount(5);
  await expect(page.getByRole('list', {name: 'Planned capabilities'}).getByText('planned')).toHaveCount(5);

  // Truthful capability copy, and provenance/attribution is visible.
  await expect(page.getByTestId('capability-note')).toContainText('No STEP/DXF import');
  await expect(page.getByTestId('asset-sha256')).toHaveText(
    'b061358770f3ad87f64228f03236ac9deedb7e1ce24caddefecdfa2ce3212e81',
  );
  await expect(page.getByRole('region', {name: 'Demo source'})).toContainText('Thompson Labs LLC');
  await expect(page.getByRole('region', {name: 'Demo source'})).toContainText('MIT');
});

test('aborts a mesh request without crashing the workspace', async ({page}) => {
  await page.route('**/demo/planetary.glb', async (route) => {
    await route.fulfill({status: 500, body: 'broken'});
  });
  await page.goto('/');
  await expect(page.getByTestId('viewer-error')).toContainText('HTTP 500');
  // The parts list and tree still work without a viewport.
  await page.getByTestId('parts-list-row-sun-gear').click();
  await expect(page.getByTestId('selection-name')).toHaveText('Sun gear');
  await expect(page.getByTestId('viewer-selection')).toContainText('Sun gear');
});

test('keeps a compact desktop layout with no horizontal overflow', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 860});
  await openWorkspace(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Three working columns at desktop width.
  const left = await page.getByRole('complementary', {name: 'Storage and assembly structure'}).boundingBox();
  const center = await page.getByTestId('viewer-frame').boundingBox();
  const right = await page.getByRole('complementary', {name: 'Selection outputs and capability status'}).boundingBox();
  expect(left!.x).toBeLessThan(center!.x);
  expect(center!.x).toBeLessThan(right!.x);
  expect(right!.x + right!.width).toBeLessThanOrEqual(1280);

  // The chat dock sits under the viewer.
  const chat = await page.getByRole('region', {name: 'Visual chat'}).boundingBox();
  expect(chat!.y).toBeGreaterThan(center!.y + center!.height - 1);

  await page.setViewportSize({width: 390, height: 844});
  await page.waitForTimeout(200);
  const narrowOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(narrowOverflow).toBeLessThanOrEqual(0);
  await expect(page.getByTestId('selection-name').or(page.getByTestId('selection-assembly'))).toBeVisible();
});

test('shows an honest demo notice and no fabricated analysis outputs', async ({page}) => {
  await openWorkspace(page);
  await expect(page.locator('#viewer-heading')).toBeVisible();
  const body = await page.locator('body').innerText();
  expect(body).toContain('No STEP/DXF import, CAD analysis, measurements or quoting exist in this build.');
  await expect(page.locator('.viewer-badge')).toContainText('Animations stopped');
  expect(body.toLowerCase()).not.toContain('quotation ready');
  await expect(page.getByRole('button', {name: /Upload/})).toHaveCount(0);
});
