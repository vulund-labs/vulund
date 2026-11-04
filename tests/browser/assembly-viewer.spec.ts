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

interface ViewerHook {
  screenPointFor: (partId: string) => {x: number; y: number} | null;
  pickAt: (x: number, y: number) => string | null;
  camera: () => {position: [number, number, number]; target: [number, number, number]; distance: number};
  stats: () => {drawCalls: number; triangles: number; geometries: number; meshes: number; frames: number};
  triangles: () => number;
  settled: () => Promise<void>;
  orthoHeight: () => number;
}

declare global {
  interface Window {
    __vulundViewer?: ViewerHook;
  }
}

async function openWorkspace(page: Page) {
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('assembly-canvas')).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => Boolean(window.__vulundViewer)), {timeout: 20_000})
    .toBe(true);
  await expect(page.getByTestId('viewer-error')).toHaveCount(0);
  await page.evaluate(() => window.__vulundViewer!.settled());
}

async function camera(page: Page) {
  const snapshot = await page.evaluate(() => window.__vulundViewer!.camera());
  // Deep copy so later mutations in the page cannot alias earlier snapshots.
  return JSON.parse(JSON.stringify(snapshot)) as Awaited<
    ReturnType<() => {position: [number, number, number]; target: [number, number, number]; distance: number}>
  >;
}

async function settled(page: Page) {
  await page.evaluate(() => window.__vulundViewer!.settled());
}

/** Clicks the real projected centre of a part on the WebGL canvas. */
/**
 * Clicks a part on the canvas. Top view looks down the shaft axis, where all
 * nine components are visible; the click itself is still real ray picking.
 */
async function clickPartOnCanvas(page: Page, partId: string) {
  await page.getByTestId('view-top').click();
  await settled(page);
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
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl'))!;
    const pixels = new Uint8Array(canvas.width * canvas.height * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let nonBackground = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      // Clear colour is #2b2d31; count anything meaningfully brighter (the model).
      if (pixels[i] > 96 || pixels[i + 1] > 96 || pixels[i + 2] > 96) nonBackground += 1;
    }
    return nonBackground / (canvas.width * canvas.height);
  });
  // The real mesh covers a modest but unmistakable share of the viewport.
  expect(brightness).toBeGreaterThan(0.008);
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

test('occluded components are not reported as pickable from other views', async ({page}) => {
  await openWorkspace(page);
  // Front view looks edge-on; the carrier plate hides the sun gear behind it.
  await page.getByTestId('view-front').click();
  await settled(page);
  const sun = await page.evaluate(() => window.__vulundViewer!.screenPointFor('sun-gear'));
  expect(sun).toBeNull();
  const carrier = await page.evaluate(() => window.__vulundViewer!.screenPointFor('carrier-plate'));
  expect(carrier).not.toBeNull();
  // Top view sees down the shaft, so every part is reachable.
  await page.getByTestId('view-top').click();
  await settled(page);
  for (const id of ['sun-gear', 'planet-pin-1', 'planet-gear-3']) {
    expect(await page.evaluate((part) => window.__vulundViewer!.screenPointFor(part), id)).not.toBeNull();
  }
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
  const cameraBefore = await camera(page);

  await page.getByTestId('mode-exploded').click();
  await expect(page.getByTestId('mode-exploded')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('mode-note')).toContainText('Exploded view');
  await expect(page.getByTestId('viewport-mode')).toHaveText('Exploded 0%');
  await expect(page.getByTestId('status-mode')).toHaveText('Mode: exploded');
  await expectSharedSelection(page, 'Planet gear 1');
  const cameraAfter = await camera(page);
  expect(cameraAfter.target).toEqual(cameraBefore.target);
  expect(cameraAfter.position).toEqual(cameraBefore.position);

  await page.getByTestId('explode-slider').fill('90');
  await expect(page.getByTestId('explode-value')).toHaveText('90%');
  await page.getByTestId('reset-explosion').click();
  await expect(page.getByTestId('explode-slider')).toHaveValue('0');
  await expect(page.getByTestId('explode-value')).toHaveText('0%');
  await settled(page);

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
  await expect(page.getByTestId('viewer-selection')).toContainText('1/9 visible');
  await expect(page.getByTestId('selection-visibility')).toHaveText('Isolated');
  await expect(page.getByTestId('viewport-part-sun-gear')).toBeVisible();
  await expect(page.locator('[data-testid^="viewport-part-"]')).toHaveCount(1);

  // Stop isolating restores every part (tree and right panel both offer it).
  await tree.getByRole('button', {name: 'Stop isolating Sun gear'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('9/9 visible');
  await expect(page.locator('[data-testid^="viewport-part-"]')).toHaveCount(9);

  // Hide one repeated instance; the other planets stay visible.
  await tree.getByRole('button', {name: 'Hide Planet gear 2'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('8/9 visible');
  await expect(page.getByTestId('parts-list-state-planet-gear-2')).toHaveText('Hidden');
  await expect(page.getByTestId('parts-list-state-planet-gear-1')).toHaveText('Visible');
  await expect(page.getByTestId('viewport-part-planet-gear-2')).toHaveCount(0);
  await expect(page.getByTestId('viewport-part-planet-gear-1')).toBeVisible();

  // Show it again from the parts list row.
  await page.getByRole('row', {name: /Planet gear 2/}).getByRole('button', {name: 'Show Planet gear 2'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('9/9 visible');
  await expect(page.getByTestId('parts-list-state-planet-gear-2')).toHaveText('Visible');
});

test('Show during isolation reveals a part instead of silently hiding it', async ({page}) => {
  await openWorkspace(page);
  const tree = page.getByRole('tree', {name: 'Assembly component tree'});
  await page.locator('#assembly-node-sun-gear').click();
  await tree.getByRole('button', {name: 'Isolate Sun gear'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('1/9 visible');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Hidden by isolation');

  // Show Ring gear while Sun gear is isolated must actually reveal it.
  await page.getByRole('row', {name: /Ring gear/}).getByRole('button', {name: 'Show Ring gear'}).click();
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Visible');
  await expect(page.getByTestId('viewport-part-ring-gear')).toBeVisible();
  await expect(page.getByTestId('viewer-selection')).toContainText('9/9 visible');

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
  await expect(page.getByTestId('viewer-selection')).toContainText('1/9 visible');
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
  const provenanceSection = page.locator('details', {has: page.locator('summary', {hasText: 'Demo source'})});
  await provenanceSection.locator('summary').click();
  await expect(provenanceSection).toContainText('Thompson Labs LLC');
  await expect(provenanceSection).toContainText('MIT');
});

test('aborts a mesh request without crashing the workspace', async ({page}) => {
  await page.route('**/demo/planetary.glb', async (route) => {
    await route.fulfill({status: 500, body: 'broken'});
  });
  await page.goto('/');
  await expect(page.getByTestId('viewer-error')).toContainText('could not be loaded');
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
  const left = await page.getByRole('complementary', {name: 'Assembly structure'}).boundingBox();
  const center = await page.getByTestId('viewer-frame').boundingBox();
  const right = await page.getByRole('complementary', {name: 'Selection inspector and capability status'}).boundingBox();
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

test('CAD camera mapping: middle-drag orbits, Ctrl+middle pans, Shift+middle dollies, wheel zooms', async ({page}) => {
  await openWorkspace(page);
  const canvas = page.getByTestId('assembly-canvas');
  const box = (await canvas.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const before = await camera(page);

  // Middle-drag orbits: position changes, target stays.
  await page.mouse.move(cx, cy);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(cx + 90, cy + 10, {steps: 12});
  await page.mouse.up({button: 'middle'});
  await settled(page);
  const orbited = await camera(page);
  expect(orbited.position).not.toEqual(before.position);
  expect(orbited.target[0]).toBeCloseTo(before.target[0], 5);
  expect(orbited.distance).toBeCloseTo(before.distance, 2);

  // Ctrl + middle-drag pans: target moves, distance holds.
  await page.waitForTimeout(250);
  await page.keyboard.down('Control');
  await page.mouse.move(cx, cy);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(cx + 70, cy + 30, {steps: 10});
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Control');
  await settled(page);
  const panned = await camera(page);
  expect(panned.target).not.toEqual(orbited.target);
  expect(panned.distance).toBeCloseTo(orbited.distance, 2);

  // Shift + middle-drag dollies: distance changes.
  await page.waitForTimeout(250);
  await page.keyboard.down('Shift');
  await page.mouse.move(cx, cy);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(cx, cy + 120, {steps: 12});
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Shift');
  await settled(page);
  const dollied = await camera(page);
  expect(Math.abs(dollied.distance - panned.distance)).toBeGreaterThan(panned.distance * 0.02);

  // Wheel zooms toward the cursor.
  await page.mouse.move(cx + 40, cy - 20);
  await page.mouse.wheel(0, -400);
  await settled(page);
  const zoomed = await camera(page);
  expect(zoomed.distance).toBeLessThan(dollied.distance);
});

test('standard views and fit move the camera predictably', async ({page}) => {
  await openWorkspace(page);
  const fitted = await camera(page);

  await page.getByTestId('view-top').click();
  await settled(page);
  const top = await camera(page);
  // Top view: the eye sits above the target on +Y.
  expect(top.position[1]).toBeGreaterThan(fitted.target[1] + top.distance * 0.8);
  expect(Math.hypot(top.position[0] - top.target[0], top.position[2] - top.target[2])).toBeLessThan(top.distance * 0.35);

  await page.getByTestId('view-front').click();
  await settled(page);
  const front = await camera(page);
  expect(Math.abs(front.position[1] - front.target[1])).toBeLessThan(front.distance * 0.35);
  expect(front.position[2]).toBeGreaterThan(front.target[2] + front.distance * 0.8);

  // Fit reframes after a large zoom-out.
  await page.getByTestId('view-iso').click();
  await settled(page);
  const iso = await camera(page);
  await page.getByTestId('assembly-canvas').focus();
  const box = (await page.getByTestId('assembly-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let step = 0; step < 6; step += 1) {
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(80);
  }
  await settled(page);
  const zoomedOut = await camera(page);
  expect(zoomedOut.distance).toBeGreaterThan(iso.distance * 1.1);
  await page.getByTestId('fit-view').click();
  await settled(page);
  const refit = await camera(page);
  expect(refit.distance).toBeLessThan(zoomedOut.distance);
  await expect(page.getByTestId('status-mode')).toHaveText('Mode: assembled');
});

test('wheel, arrow keys and F still move the camera after the viewer has gone idle', async ({page}) => {
  await openWorkspace(page);
  const canvas = page.getByTestId('assembly-canvas');
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  // Let the viewport settle to a fully idle state first.
  await settled(page);
  await page.waitForTimeout(400);
  const idleFrames = await page.evaluate(() => window.__vulundViewer!.stats().frames);
  expect(await page.evaluate(() => window.__vulundViewer!.stats().frames)).toBe(idleFrames);

  // Wheel must wake the loop: the camera state changes *and* frames are drawn.
  const beforeWheel = await camera(page);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(600);
  const afterWheel = await camera(page);
  const wheelFrames = await page.evaluate(() => window.__vulundViewer!.stats().frames);
  expect(afterWheel.distance).not.toBeCloseTo(beforeWheel.distance, 4);
  expect(wheelFrames).toBeGreaterThan(idleFrames);

  // Arrow-key orbit must draw frames too, not merely update internal state.
  await settled(page);
  await page.waitForTimeout(400);
  const beforeKeys = await camera(page);
  const keyFrames = await page.evaluate(() => window.__vulundViewer!.stats().frames);
  await canvas.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(600);
  const afterKeys = await camera(page);
  expect(afterKeys.position).not.toEqual(beforeKeys.position);
  expect(await page.evaluate(() => window.__vulundViewer!.stats().frames)).toBeGreaterThan(keyFrames);

  // F (fit) must render from an idle state.
  await relaxedZoom(page, 3);
  await settled(page);
  await page.waitForTimeout(400);
  const beforeFit = await camera(page);
  const fitFrames = await page.evaluate(() => window.__vulundViewer!.stats().frames);
  await canvas.focus();
  await page.keyboard.press('f');
  await page.waitForTimeout(800);
  const afterFit = await camera(page);
  expect(afterFit.distance).not.toBeCloseTo(beforeFit.distance, 3);
  expect(await page.evaluate(() => window.__vulundViewer!.stats().frames)).toBeGreaterThan(fitFrames);
});

async function relaxedZoom(page: Page, times: number) {
  const box = (await page.getByTestId('assembly-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let step = 0; step < times; step += 1) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(80);
  }
}

test('keyboard plus and minus zoom in and out without clamping to the near limit', async ({page}) => {
  await openWorkspace(page);
  const canvas = page.getByTestId('assembly-canvas');
  await canvas.focus();
  const start = await camera(page);

  await page.keyboard.press('=');
  await settled(page);
  const zoomedIn = await camera(page);
  expect(zoomedIn.distance).toBeLessThan(start.distance);

  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await settled(page);
  const zoomedOut = await camera(page);
  expect(zoomedOut.distance).toBeGreaterThan(zoomedIn.distance * 1.2);
  // Zooming out must not slam into minDistance.
  expect(zoomedOut.distance).toBeGreaterThan(0.05);
});

test('projection toggle keeps an off-centre target in both directions', async ({page}) => {
  await openWorkspace(page);
  const canvas = page.getByTestId('assembly-canvas');
  const box = (await canvas.boundingBox())!;
  // Pan away from the origin, then switch projection both ways.
  await page.keyboard.down('Control');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(box.x + box.width / 2 + 130, box.y + box.height / 2 + 80, {steps: 12});
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Control');
  await settled(page);
  const panned = await camera(page);
  expect(Math.hypot(...panned.target)).toBeGreaterThan(0.002);

  await page.getByTestId('toggle-projection').click();
  await settled(page);
  const ortho = await camera(page);
  expect(ortho.target[0]).toBeCloseTo(panned.target[0], 4);
  expect(ortho.target[1]).toBeCloseTo(panned.target[1], 4);
  expect(ortho.target[2]).toBeCloseTo(panned.target[2], 4);

  await page.getByTestId('toggle-projection').click();
  await settled(page);
  const perspective = await camera(page);
  expect(perspective.target[0]).toBeCloseTo(panned.target[0], 4);
  expect(perspective.target[2]).toBeCloseTo(panned.target[2], 4);
});

test('an earlier Fit or Home does not replay on later unrelated actions', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('fit-view').click();
  await settled(page);

  // Move away from the fitted view, then use selection/mode only.
  await relaxedZoom(page, 3);
  await settled(page);
  const beforeUnrelated = await camera(page);
  await page.getByTestId('parts-list-row-ring-gear').click();
  await page.getByTestId('mode-exploded').click();
  await settled(page);
  const afterUnrelated = await camera(page);
  expect(afterUnrelated.distance).toBeCloseTo(beforeUnrelated.distance, 3);
  expect(afterUnrelated.position).toEqual(beforeUnrelated.position);
  expect(afterUnrelated.target).toEqual(beforeUnrelated.target);

  // Same for Home: one Home, then unrelated actions must not refit.
  await page.getByTestId('mode-assembled').click();
  await page.getByTestId('reset-view').click();
  await settled(page);
  await relaxedZoom(page, 3);
  await settled(page);
  const afterHome = await camera(page);
  await page.getByTestId('parts-list-row-sun-gear').click();
  await page.getByTestId('display-mode').selectOption('shaded');
  await settled(page);
  const afterSelection = await camera(page);
  expect(afterSelection.distance).toBeCloseTo(afterHome.distance, 3);
});

test('projection toggle switches perspective/orthographic without losing the camera target', async ({page}) => {
  await openWorkspace(page);
  const before = await camera(page);
  await expect(page.getByTestId('axis-triad')).toHaveAttribute('data-projection', 'perspective');
  await page.getByTestId('toggle-projection').click();
  await settled(page);
  await expect(page.getByTestId('toggle-projection')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('axis-triad')).toHaveAttribute('data-projection', 'orthographic');
  const after = await camera(page);
  expect(Math.abs(after.target[0] - before.target[0])).toBeLessThan(0.01);
  expect(Math.abs(after.target[1] - before.target[1])).toBeLessThan(0.01);
  await page.getByTestId('toggle-projection').click();
  await expect(page.getByTestId('axis-triad')).toHaveAttribute('data-projection', 'perspective');
});

test('wheel and Shift+middle zoom the model in orthographic mode', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('toggle-projection').click();
  await settled(page);
  await page.waitForTimeout(300);
  const box = (await page.getByTestId('assembly-canvas').boundingBox())!;
  const centre = {x: box.x + box.width / 2, y: box.y + box.height / 2};
  const extent = () => page.evaluate(() => window.__vulundViewer!.orthoHeight());
  const start = await extent();

  // Wheel zooms in: the visible orthographic height shrinks.
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.wheel(0, -400);
  await settled(page);
  const zoomedIn = await extent();
  expect(zoomedIn).toBeLessThan(start * 0.95);

  // Wheel back out: the visible height grows again.
  await page.mouse.wheel(0, 400);
  await settled(page);
  const zoomedOut = await extent();
  expect(zoomedOut).toBeGreaterThan(zoomedIn * 1.02);

  // Shift + middle drag must zoom the model, not just slide the eye.
  await page.keyboard.down('Shift');
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(centre.x, centre.y + 140, {steps: 12});
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Shift');
  await settled(page);
  const afterDolly = await extent();
  expect(Math.abs(afterDolly - zoomedOut)).toBeGreaterThan(zoomedOut * 0.02);

  // Keyboard zoom shares the same zoom state as the wheel.
  await page.getByTestId('assembly-canvas').focus();
  const beforeKey = await extent();
  await page.keyboard.press('=');
  await settled(page);
  expect(await extent()).toBeLessThan(beforeKey * 0.95);

  // In perspective the wheel still dollies the camera rather than the frustum.
  await page.getByTestId('toggle-projection').click();
  await settled(page);
  const beforePerspective = await camera(page);
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.wheel(0, -300);
  await settled(page);
  const afterPerspective = await camera(page);
  expect(afterPerspective.distance).toBeLessThan(beforePerspective.distance);
});

test('orthographic keyboard zoom persists and matches the rendered frustum', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('toggle-projection').click();
  await settled(page);
  const canvas = page.getByTestId('assembly-canvas');
  const extent = () => page.evaluate(() => window.__vulundViewer!.orthoHeight());
  const start = await extent();

  await canvas.focus();
  await page.keyboard.press('=');
  await settled(page);
  const zoomed = await extent();
  expect(zoomed).toBeLessThan(start * 0.95);

  // The value must survive later frames, not be recomputed back to the fit.
  await page.waitForTimeout(700);
  expect(await extent()).toBeCloseTo(zoomed, 5);

  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await settled(page);
  const keyboardOut = await extent();
  expect(keyboardOut).toBeGreaterThan(zoomed * 1.2);

  // Interleaving wheel and keyboard must compose, not cancel.
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);
  await settled(page);
  const afterWheel = await extent();
  expect(afterWheel).toBeLessThan(keyboardOut * 0.98);
  await canvas.focus();
  await page.keyboard.press('-');
  await settled(page);
  expect(await extent()).toBeGreaterThan(afterWheel * 1.01);
});

test('display modes switch between shaded-with-edges, shaded and wireframe', async ({page}) => {
  await openWorkspace(page);
  const display = page.getByTestId('display-mode');
  await expect(display).toHaveValue('shaded-edges');
  await expect(page.getByTestId('viewer-frame')).toHaveAttribute('data-display', 'shaded-edges');

  await display.selectOption('shaded');
  await expect(page.getByTestId('viewer-frame')).toHaveAttribute('data-display', 'shaded');
  await expect(page.getByTestId('viewport-hud')).toContainText('Shaded');

  await display.selectOption('wireframe');
  await expect(page.getByTestId('viewer-frame')).toHaveAttribute('data-display', 'wireframe');
  await expect(page.getByTestId('viewport-hud')).toContainText('Wireframe');

  await display.selectOption('shaded-edges');
  await expect(page.getByTestId('viewer-frame')).toHaveAttribute('data-display', 'shaded-edges');
  // Geometry is not rebuilt when display changes.
  const stats = await page.evaluate(() => window.__vulundViewer!.stats());
  expect(stats.geometries).toBe(18); // 9 meshes + 9 cached edge geometries
});

test('tree filter narrows components and keeps the selection intact', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('tree-search').fill('planet');
  const tree = page.getByRole('tree', {name: 'Assembly component tree'});
  await expect(tree.getByRole('treeitem')).toHaveCount(9); // assembly + carrier/ring/sun groups + planets + pins groups + 3 gears + 3 pins
  await expect(tree.getByRole('button', {name: /Sun gear/})).toHaveCount(0);
  await page.locator('#assembly-node-planet-gear-2').click();
  await expectSharedSelection(page, 'Planet gear 2');
  await page.getByTestId('tree-search').fill('ring');
  await expect(tree.getByRole('treeitem')).toHaveCount(3); // assembly + group + ring part
  await expect(page.getByTestId('selection-name')).toHaveText('Planet gear 2');
});

test('command strip isolates and hides the current selection', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('parts-list-row-sun-gear').click();
  await page.getByTestId('isolate-selection').click();
  await settled(page);
  await expect(page.getByTestId('status-visible')).toHaveText('Visible: 1/9');
  await page.getByTestId('isolate-selection').click();
  await expect(page.getByTestId('status-visible')).toHaveText('Visible: 9/9');
  await page.getByTestId('hide-selection').click();
  await expect(page.getByTestId('status-visible')).toHaveText('Visible: 8/9');
  await page.getByTestId('show-all').click();
  await expect(page.getByTestId('status-visible')).toHaveText('Visible: 9/9');
});

test('desktop workbench is dense with stable three-column layout', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 860});
  await openWorkspace(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // Dense: the workbench fits the viewport rather than scrolling the page.
  const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(pageHeight).toBeLessThanOrEqual(2);

  const left = (await page.getByRole('complementary', {name: 'Assembly structure'}).boundingBox())!;
  const view = (await page.getByTestId('viewer-frame').boundingBox())!;
  const right = (await page.getByRole('complementary', {name: 'Selection inspector and capability status'}).boundingBox())!;
  expect(left.width).toBeGreaterThanOrEqual(220);
  expect(left.width).toBeLessThanOrEqual(280);
  expect(right.width).toBeGreaterThanOrEqual(280);
  expect(right.width).toBeLessThanOrEqual(320);
  expect(view.width).toBeGreaterThan(left.width + right.width);
  expect(right.x + right.width).toBeLessThanOrEqual(1280);

  // Status bar reports mode, selection and count; command strip is grouped.
  await expect(page.getByTestId('status-bar')).toBeVisible();
  await expect(page.getByRole('navigation', {name: 'Assembly commands'})).toBeVisible();
  for (const group of ['View', 'Selection', 'Display']) {
    await expect(page.getByRole('group', {name: group, exact: true})).toBeVisible();
  }
  const fontSize = await page.getByTestId('parts-list-row-sun-gear').evaluate((node) => getComputedStyle(node).fontSize);
  expect(parseFloat(fontSize)).toBeLessThanOrEqual(13);

  // Panel headers are not duplicated.
  await expect(page.getByRole('heading', {name: 'Capability status', exact: true})).toHaveCount(1);
});

test('shows an honest demo notice and no fabricated analysis outputs', async ({page}) => {
  await openWorkspace(page);
  await expect(page.locator('#viewer-heading')).toBeVisible();
  const body = await page.locator('body').innerText();
  expect(body).toContain('No STEP/DXF import, CAD analysis, measurements or quoting exist in this build.');
  await expect(page.locator('.viewport-badge')).toContainText('ANIMATIONS STOPPED');
  expect(body.toLowerCase()).not.toContain('quotation ready');
  await expect(page.getByRole('button', {name: /Upload/})).toHaveCount(0);
});
