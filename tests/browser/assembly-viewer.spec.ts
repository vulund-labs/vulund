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
  gizmoTips: () => Array<{axis: string; x: number; y: number}>;
  visibleWorldHeight: () => number;
  surfacePointAt: (x: number, y: number) => [number, number, number] | null;
  projectClientPoint: (point: [number, number, number]) => {x: number; y: number} | null;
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
  await expect(page.getByTestId('viewer-selection')).toContainText(partName);
}

function slug(partName: string) {
  return partName.toLowerCase().replace(/\s+/g, '-');
}

test('loads the demo assembly and exposes all nine independently selectable components', async ({page}) => {
  await openWorkspace(page);
  const tree = page.getByRole('tree', {name: 'Workspace tree'});
  // workspace + 2 folders + 3 documents, all expanded by default.
  await expect(tree.getByRole('treeitem')).toHaveCount(6);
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

test('a mesh click selects the same component in the tree, BOM and inspector', async ({page}) => {
  await openWorkspace(page);
  // Expand the assembly document so its component rows are visible.
  await expect(page.getByTestId('chevron-doc-assembly')).toBeVisible();
  await page.getByTestId('chevron-doc-assembly').click();
  const componentRow = page.locator('li[role="treeitem"]:has(#assembly-node-planet-gear-1)');
  await expect(componentRow).toHaveCount(1);

  // Real canvas pick of Planet gear 1.
  await clickPartOnCanvas(page, 'planet-gear-1');
  await expect(page.getByTestId('selection-id')).toHaveText('planet-gear-1');
  await expect(page.getByTestId('selection-name')).toHaveText('Planet gear 1');
  // Tree highlights the component, not just the document.
  await expect(componentRow).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('li[role="treeitem"]:has(#assembly-node-doc-assembly)')).toHaveAttribute(
    'aria-selected',
    'false',
  );
  // BOM row and inspector agree.
  await expect(page.getByTestId('parts-list-row-planet-gear-1')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[aria-pressed="true"][data-testid^="parts-list-row-"]')).toHaveCount(1);

  // A component click in the tree selects that same mesh everywhere.
  await page.locator('#assembly-node-planet-pin-3').click();
  await expect(page.getByTestId('selection-id')).toHaveText('planet-pin-3');
  await expect(page.getByTestId('parts-list-row-planet-pin-3')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('li[role="treeitem"]:has(#assembly-node-planet-pin-3)')).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // Opening the document selects the whole assembly, which highlights the
  // document node and clears the component highlight.
  await page.locator('#assembly-node-doc-assembly').click();
  await expect(page.locator('li[role="treeitem"]:has(#assembly-node-doc-assembly)')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.locator('li[role="treeitem"]:has(#assembly-node-planet-pin-3)'),
  ).toHaveAttribute('aria-selected', 'false');
});

test('parts list and tree clicks also drive the shared selection', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('parts-list-row-ring-gear').click();
  await expectSharedSelection(page, 'Ring gear');

  await page.getByTestId('parts-list-row-planet-pin-3').click();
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

  // One clear visibility control per BOM row; isolate lives in the inspector.
  const sunRow = page.getByRole('row', {name: /Sun gear/});
  await expect(sunRow.getByRole('button', {name: 'Hide Sun gear'})).toBeVisible();
  await expect(sunRow.getByRole('button')).toHaveCount(2); // visibility + row header button
  await expect(page.getByTestId('selection-actions').getByRole('button', {name: 'Isolate'})).toBeVisible();

  // Isolate from the selection inspector.
  await page.getByTestId('selection-actions').getByRole('button', {name: 'Isolate'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('1/9 visible');
  await expect(page.getByTestId('selection-visibility')).toHaveText('Isolated');
  await expect(page.getByTestId('viewport-part-sun-gear')).toBeVisible();
  await expect(page.locator('[data-testid^="viewport-part-"]')).toHaveCount(1);

  // Stop isolating restores every part.
  await page.getByTestId('selection-actions').getByRole('button', {name: 'Stop isolate'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('9/9 visible');
  await expect(page.locator('[data-testid^="viewport-part-"]')).toHaveCount(9);

  // Hide one repeated instance; the other planets stay visible.
  await page.getByRole('row', {name: /Planet gear 2/}).getByRole('button', {name: 'Hide Planet gear 2'}).click();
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
  await page.getByTestId('parts-list-row-sun-gear').click();
  await page.getByTestId('selection-actions').getByRole('button', {name: 'Isolate'}).click();
  await expect(page.getByTestId('viewer-selection')).toContainText('1/9 visible');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Hidden by isolation');

  // Show Ring gear while Sun gear is isolated must actually reveal it.
  await page.getByRole('row', {name: /Ring gear/}).getByRole('button', {name: 'Show Ring gear'}).click();
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Visible');
  await expect(page.getByTestId('viewport-part-ring-gear')).toBeVisible();
  await expect(page.getByTestId('viewer-selection')).toContainText('9/9 visible');

  // And a hidden part can be shown again from the list.
  await page.getByRole('row', {name: /Planet pin 1/}).getByRole('button', {name: 'Hide Planet pin 1'}).click();
  await expect(page.getByTestId('parts-list-state-planet-pin-1')).toHaveText('Hidden');
  await page.getByRole('row', {name: /Planet pin 1/}).getByRole('button', {name: 'Show Planet pin 1'}).click();
  await expect(page.getByTestId('parts-list-state-planet-pin-1')).toHaveText('Visible');
});

test('row visibility and inspector isolate actions activate with Enter and Space', async ({page}) => {
  await openWorkspace(page);
  const row = page.getByRole('row', {name: /Ring gear/});
  await page.getByTestId('parts-list-row-ring-gear').click();
  await expectSharedSelection(page, 'Ring gear');

  // Enter on the row's Hide button must hide the part, not just re-select it.
  const hide = row.getByRole('button', {name: 'Hide Ring gear'});
  await hide.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Hidden');
  await expect(page.getByTestId('viewport-part-ring-gear')).toHaveCount(0);
  await expectSharedSelection(page, 'Ring gear');

  // Space on the Show button reveals it again.
  const show = row.getByRole('button', {name: 'Show Ring gear'});
  await show.focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Visible');

  // Isolate is a labelled inspector action and must also work from the keyboard.
  const isolate = page.getByTestId('selection-actions').getByRole('button', {name: 'Isolate'});
  await isolate.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('viewer-selection')).toContainText('1/9 visible');
  await expect(page.getByTestId('parts-list-state-ring-gear')).toHaveText('Isolated');
});

test('chat dock collapses and reflects the shared selection', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('parts-list-row-carrier-plate').click();
  const chat = page.getByTestId('chat-toggle');
  await expect(chat).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('chat-context')).toContainText('Carrier plate');
  await chat.click();
  await expect(chat).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', {name: /Which components drive the ring gear/})).toBeHidden();
  await chat.click();
  await expect(page.getByRole('button', {name: /Which components drive the ring gear/})).toBeVisible();
  await expect(page.getByRole('button', {name: /Which components drive the ring gear/})).toBeDisabled();
});

test('the 3D gizmo tracks the camera and clicking an axis moves the view', async ({page}) => {
  await openWorkspace(page);
  // The static XYZ badge is gone; the gizmo is real geometry picked from the canvas.
  await expect(page.locator('.axis-triad')).toHaveCount(0);
  // Every axis has a visible, labelled arrowhead.
  const labelled = await page.evaluate(() => window.__vulundViewer!.gizmoTips().map((tip) => tip.axis));
  expect(labelled).toEqual(
    expect.arrayContaining(['x+', 'x-', 'y+', 'y-', 'z+', 'z-']),
  );

  const tipsFor = (axis: string) =>
    page.evaluate((wanted) => window.__vulundViewer!.gizmoTips().find((tip) => tip.axis === wanted)!, axis);

  for (const [axis, expected] of [
    ['x+', [1, 0, 0]],
    ['x-', [-1, 0, 0]],
    ['y+', [0, 1, 0]],
    ['y-', [0, -1, 0]],
    ['z+', [0, 0, 1]],
    ['z-', [0, 0, -1]],
  ] as const) {
    const tip = await tipsFor(axis);
    expect(tip, `gizmo tip ${axis}`).toBeTruthy();
    await page.mouse.click(tip.x, tip.y);
    await page.waitForTimeout(700);
    await settled(page);
    const camera = await page.evaluate(() => window.__vulundViewer!.camera());
    const norm = Math.hypot(...camera.position);
    for (let i = 0; i < 3; i += 1) {
      expect(camera.position[i] / norm).toBeCloseTo(expected[i], 1);
    }
  }

  // The gizmo follows camera rotation: tips move after an orbit.
  const before = await tipsFor('x+');
  const box = (await page.getByTestId('assembly-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 30, {steps: 10});
  await page.mouse.up({button: 'middle'});
  await settled(page);
  const after = await tipsFor('x+');
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(6);
});

test('gizmo click preserves the current target', async ({page}) => {
  await openWorkspace(page);
  const box = (await page.getByTestId('assembly-canvas').boundingBox())!;
  // Pan away first so the target is non-zero.
  await page.keyboard.down('Control');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 40, {steps: 10});
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Control');
  await settled(page);
  const panned = await page.evaluate(() => window.__vulundViewer!.camera());

  const tip = await page.evaluate(() => window.__vulundViewer!.gizmoTips().find((entry) => entry.axis === 'y+')!);
  await page.mouse.click(tip.x, tip.y);
  await page.waitForTimeout(700);
  await settled(page);
  const after = await page.evaluate(() => window.__vulundViewer!.camera());
  for (let i = 0; i < 3; i += 1) expect(after.target[i]).toBeCloseTo(panned.target[i], 3);
  // Sensible distance: preserved, not jumped to the minimum.
  expect(after.distance).toBeGreaterThan(0.05);
});

test('navigation presets map input and persist the choice', async ({page}) => {
  await openWorkspace(page);
  const preset = page.getByTestId('nav-preset');
  await expect(preset).toHaveValue('solidworks');
  await expect(page.getByTestId('nav-hint')).toContainText('Ctrl');

  // SolidWorks: MMB orbits, Ctrl+MMB pans, Shift+MMB zooms.
  const box = (await page.getByTestId('assembly-canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const before = await camera(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(cx + 80, cy, {steps: 10});
  await page.mouse.up({button: 'middle'});
  await settled(page);
  const orbited = await camera(page);
  expect(orbited.position).not.toEqual(before.position);
  expect(orbited.target).toEqual(before.target);

  await page.keyboard.down('Control');
  await page.mouse.move(cx, cy);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(cx + 70, cy + 30, {steps: 10});
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Control');
  await settled(page);
  const panned = await camera(page);
  expect(panned.target).not.toEqual(orbited.target);

  // AutoCAD: MMB pans instead of orbiting, Shift+MMB orbits.
  await preset.selectOption('autocad');
  await expect(preset).toHaveValue('autocad');
  await expect(page.getByTestId('nav-hint')).toContainText('Middle drag pan');
  const beforeAuto = await camera(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(cx + 60, cy + 20, {steps: 8});
  await page.mouse.up({button: 'middle'});
  await settled(page);
  const autoPanned = await camera(page);
  expect(autoPanedTargetChanged(autoPanned, beforeAuto)).toBe(true);

  await page.keyboard.down('Shift');
  await page.mouse.move(cx, cy);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(cx + 70, cy + 10, {steps: 8});
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Shift');
  await settled(page);
  const autoOrbited = await camera(page);
  expect(autoOrbited.position).not.toEqual(autoPanned.position);
  expect(autoOrbited.target).toEqual(autoPanned.target);

  // Mouse preset shows visible tools; CAD presets hide them.
  await preset.selectOption('mouse');
  await expect(page.getByTestId('tool-orbit')).toBeVisible();
  await preset.selectOption('solidworks');
  await expect(page.getByTestId('tool-orbit')).toHaveCount(0);

  // Persisted across reload.
  await page.reload();
  await openWorkspace(page);
  await expect(page.getByTestId('nav-preset')).toHaveValue('solidworks');
});

function autoPanedTargetChanged(
  after: {target: [number, number, number]},
  before: {target: [number, number, number]},
) {
  return after.target.some((value, index) => Math.abs(value - before.target[index]) > 1e-4);
}

test('trackpad preset pans on two-finger scroll and zooms on ctrl-wheel pinch', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('nav-preset').selectOption('trackpad');
  await expect(page.getByTestId('nav-hint')).toContainText('two-finger scroll to pan');
  const box = (await page.getByTestId('assembly-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  // Plain wheel is a two-finger scroll in this preset: it pans.
  const beforeScroll = await camera(page);
  await page.mouse.wheel(0, 200);
  await settled(page);
  const afterScroll = await camera(page);
  expect(autoPanedTargetChanged(afterScroll, beforeScroll)).toBe(true);
  expect(afterScroll.distance).toBeCloseTo(beforeScroll.distance, 2);

  // Ctrl+wheel is the browser's pinch gesture (MDN WheelEvent.ctrlKey): it zooms.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await settled(page);
  const afterPinch = await camera(page);
  expect(afterPinch.distance).toBeLessThan(afterScroll.distance);

  // Visible zoom tool exists for the simple presets.
  await expect(page.getByTestId('tool-zoom')).toBeVisible();
  await page.getByTestId('tool-pan').click();
  await expect(page.getByTestId('tool-pan')).toHaveAttribute('aria-pressed', 'true');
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
  const left = await page.getByRole('complementary', {name: 'Workspace structure'}).boundingBox();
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

test('a short Ctrl+middle pan keeps the model framed instead of flinging it away', async ({page}) => {
  await openWorkspace(page);
  const canvas = page.getByTestId('assembly-canvas');
  const box = (await canvas.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const before = await camera(page);
  const worldHeight = await page.evaluate(() => window.__vulundViewer!.visibleWorldHeight());

  // A 120 px drag on a ~0.14 m model must move the target by a fraction of the
  // visible world height, not by one metre per pixel.
  await page.keyboard.down('Control');
  await page.mouse.move(cx, cy);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(cx + 120, cy + 40, {steps: 12});
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Control');
  await settled(page);
  const after = await camera(page);

  const moved = Math.hypot(
    after.target[0] - before.target[0],
    after.target[1] - before.target[1],
    after.target[2] - before.target[2],
  );
  expect(moved).toBeGreaterThan(0); // it did pan
  // Bounded by the visible extent: a 120 px drag is well under one full screen.
  expect(moved).toBeLessThan(worldHeight * 0.6);
  // The model is still on screen: every part remains projectable.
  for (const id of ['sun-gear', 'ring-gear', 'planet-gear-1']) {
    expect(await page.evaluate((part) => window.__vulundViewer!.screenPointFor(part), id)).not.toBeNull();
  }
});

test('one wheel event applies exactly one camera operation per preset', async ({page}) => {
  await openWorkspace(page);
  const canvas = page.getByTestId('assembly-canvas');
  const box = (await canvas.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // SolidWorks (default): a single notch dollies once, not twice.
  const before = await camera(page);
  const worldHeight = await page.evaluate(() => window.__vulundViewer!.visibleWorldHeight());
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -100);
  await settled(page);
  const after = await camera(page);
  const ratio = after.distance / before.distance;
  // A single native notch narrows the distance by a bounded step; a doubled
  // application would compound it far below this band.
  expect(ratio).toBeLessThan(0.9);
  expect(ratio).toBeGreaterThan(0.45);

  // Trackpad: plain wheel pans once (bounded), never both pan and truck natively.
  await page.getByTestId('nav-preset').selectOption('trackpad');
  const beforePan = await camera(page);
  await page.mouse.wheel(0, 100);
  await settled(page);
  const afterPan = await camera(page);
  const panned = Math.hypot(
    afterPan.target[0] - beforePan.target[0],
    afterPan.target[1] - beforePan.target[1],
    afterPan.target[2] - beforePan.target[2],
  );
  expect(panned).toBeGreaterThan(0);
  expect(panned).toBeLessThan(worldHeight * 0.5);
  expect(afterPan.distance).toBeCloseTo(beforePan.distance, 3);
});

test('wheel zoom keeps the surface point under the cursor fixed in both projections', async ({page}) => {
  await openWorkspace(page);
  const project = (point: [number, number, number]) =>
    page.evaluate((p) => window.__vulundViewer!.projectClientPoint(p), point);

  for (const projection of ['perspective', 'orthographic'] as const) {
    if (projection === 'orthographic') {
      await page.getByTestId('toggle-projection').click();
      await settled(page);
    }

    // Pick a real, off-centre surface point *for this projection*, then capture
    // that world point once. Re-picking by NDC would move with the geometry and
    // hide the drift this asserts against.
    const pick = await page.evaluate(() => {
      const v = window.__vulundViewer!;
      for (const id of ['planet-gear-1', 'planet-gear-2', 'ring-gear', 'carrier-plate']) {
        const point = v.screenPointFor(id);
        if (point) return point;
      }
      return null;
    });
    expect(pick, `expected a projectable mesh point in ${projection}`).not.toBeNull();
    const px = pick!.x;
    const py = pick!.y;
    const anchor = await page.evaluate(([x, y]) => window.__vulundViewer!.surfacePointAt(x, y), [px, py]);
    expect(anchor, `expected a surface anchor in ${projection}`).not.toBeNull();

    // Sanity: the anchor is real geometry under the cursor, not the fallback.
    const picked = await page.evaluate(([x, y]) => window.__vulundViewer!.pickAt(x, y), [px, py]);
    expect(picked, `expected geometry under the cursor in ${projection}`).not.toBeNull();

    await page.mouse.move(px, py);
    // Plain wheel and Ctrl+wheel/pinch must both keep the anchor pinned.
    for (const ctrl of [false, true]) {
      for (const delta of [-30, -30, 30]) {
        const before = await project(anchor!);
        expect(before).not.toBeNull();
        if (ctrl) await page.keyboard.down('Control');
        await page.mouse.wheel(0, delta);
        if (ctrl) await page.keyboard.up('Control');
        await settled(page);
        const after = await project(anchor!);
        expect(after, `anchor left the view in ${projection}${ctrl ? ' (ctrl)' : ''}`).not.toBeNull();
        expect(
          Math.hypot(after!.x - before!.x, after!.y - before!.y),
          `cursor-centred zoom drift in ${projection}${ctrl ? ' (ctrl)' : ''}`,
        ).toBeLessThan(3);
      }
    }
  }
});

test('trackpad scroll pans on both axes exactly once', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('nav-preset').selectOption('trackpad');
  const box = (await page.getByTestId('assembly-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const target = async () => (await camera(page)).target;

  // Horizontal-only scroll must move the target horizontally.
  const h0 = await target();
  await page.mouse.wheel(160, 0);
  await settled(page);
  const h1 = await target();
  const horizontal = Math.hypot(h1[0] - h0[0], h1[2] - h0[2]);
  expect(horizontal).toBeGreaterThan(0);
  expect(Math.abs(h1[1] - h0[1])).toBeLessThan(horizontal * 0.35);

  // Diagonal scroll moves on both axes, and by roughly the vector sum.
  const d0 = await target();
  await page.mouse.wheel(140, 140);
  await settled(page);
  const d1 = await target();
  const dx = Math.hypot(d1[0] - d0[0], d1[2] - d0[2]);
  const dy = Math.abs(d1[1] - d0[1]);
  expect(dx).toBeGreaterThan(0);
  expect(dy).toBeGreaterThan(0);
  // Not double-applied: a diagonal of 140/140 stays comparable to one axis' 160.
  expect(dx).toBeLessThan(horizontal * 3);
});

test('a component-only filter keeps the assembly and selects the instance', async ({page}) => {
  await openWorkspace(page);
  const tree = page.getByRole('tree', {name: 'Workspace tree'});

  // Filter by a name that exists only as a component instance.
  await page.getByTestId('tree-search').fill('Carrier plate');
  await expect(tree.getByRole('treeitem')).toHaveCount(5); // workspace + 2 folders + assembly + component
  await expect(page.locator('#assembly-node-doc-assembly')).toBeVisible();
  const componentRow = page.locator('li[role="treeitem"]:has(#assembly-node-carrier-plate)');
  await expect(componentRow).toHaveCount(1);
  await page.locator('#assembly-node-carrier-plate').click();
  await expect(page.getByTestId('selection-id')).toHaveText('carrier-plate');
  await expect(page.getByTestId('parts-list-row-carrier-plate')).toHaveAttribute('aria-pressed', 'true');

  // "Planet gear 2" likewise matches through the component list.
  await page.getByTestId('tree-search').fill('Planet gear 2');
  await expect(page.locator('#assembly-node-planet-gear-2')).toBeVisible();
  await page.locator('#assembly-node-planet-gear-2').click();
  await expect(page.getByTestId('selection-id')).toHaveText('planet-gear-2');
});

test('tree keyboard navigation moves DOM focus and Enter selects a component', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('chevron-doc-assembly').click();
  await page.locator('#assembly-node-doc-assembly').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#assembly-node-carrier-plate')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#assembly-node-ring-gear')).toBeFocused();

  // Enter on a focused component selects that mesh everywhere.
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('selection-id')).toHaveText('ring-gear');
  await expect(page.getByTestId('parts-list-row-ring-gear')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('viewer-selection')).toContainText('Ring gear');
  await expect(page.locator('li[role="treeitem"]:has(#assembly-node-ring-gear)')).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // Home/End move real focus too, not just internal state.
  const lastRowId = await page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('.tree-item')];
    return rows[rows.length - 1]?.id ?? '';
  });
  expect(lastRowId).not.toBe('');
  await page.keyboard.press('End');
  await expect(page.locator(`#${lastRowId}`)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.locator('#assembly-node-ws-demo')).toBeFocused();
});

test('resizing after navigation preserves the camera; only load auto-fits', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('view-top').click();
  await settled(page);
  const beforeList = await camera(page);
  await expect(page.locator('li[role="treeitem"]:has(#assembly-node-doc-assembly)')).toHaveCount(1);

  // Switch to List and back, waiting beyond the auto-refit timer.
  await page.getByTestId('mode-list').click();
  await page.waitForTimeout(900);
  await page.getByTestId('mode-assembled').click();
  await page.waitForTimeout(900);
  await settled(page);
  const afterList = await camera(page);
  expect(afterList.target).toEqual(beforeList.target);
  expect(afterList.position[1]).toBeCloseTo(beforeList.position[1], 3);

  // A window resize must also keep the camera.
  await page.setViewportSize({width: 1180, height: 820});
  await page.waitForTimeout(900);
  await settled(page);
  const afterResize = await camera(page);
  expect(afterResize.target).toEqual(afterList.target);
  await expect(page.getByTestId('assembly-canvas')).toBeVisible();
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
  for (let step = 1; step <= 4; step += 1) {
    await page.mouse.move(
      box.x + box.width / 2 + step * 40,
      box.y + box.height / 2 + step * 20,
      {steps: 4},
    );
  }
  await page.mouse.up({button: 'middle'});
  await page.keyboard.up('Control');
  await settled(page);
  await page.waitForTimeout(200);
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
  await expect(page.locator('canvas')).toHaveAttribute('data-projection', 'perspective');
  await page.getByTestId('toggle-projection').click();
  await settled(page);
  await expect(page.getByTestId('toggle-projection')).toHaveAttribute('aria-pressed', 'true');
  const after = await camera(page);
  expect(Math.abs(after.target[0] - before.target[0])).toBeLessThan(0.01);
  expect(Math.abs(after.target[1] - before.target[1])).toBeLessThan(0.01);
  await page.getByTestId('toggle-projection').click();
  await expect(page.locator('canvas')).toHaveAttribute('data-projection', 'perspective');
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

  // Wheel zooms in. The step size follows the platform's wheel units, so
  // assert direction and accumulation rather than a platform-specific ratio.
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.wheel(0, -30);
  await settled(page);
  const oneNotch = await extent();
  expect(oneNotch).toBeLessThan(start);
  await page.mouse.wheel(0, -30);
  await settled(page);
  const zoomedIn = await extent();
  expect(zoomedIn).toBeLessThan(oneNotch);

  // Wheel back out: the visible height grows again.
  await page.mouse.wheel(0, 30);
  await settled(page);
  const oneOut = await extent();
  expect(oneOut).toBeGreaterThan(zoomedIn);
  await page.mouse.wheel(0, 30);
  await settled(page);
  const zoomedOut = await extent();
  expect(zoomedOut).toBeGreaterThan(oneOut);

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
  // 9 mesh geometries + 9 cached edge geometries + grid + gizmo parts.
  const before = stats.geometries;
  await display.selectOption('wireframe');
  await expect.poll(async () => (await page.evaluate(() => window.__vulundViewer!.stats())).geometries).toBe(before);
});

test('workspace tree filters documents and keeps the selection intact', async ({page}) => {
  await openWorkspace(page);
  await page.getByTestId('tree-search').fill('ring');
  const tree = page.getByRole('tree', {name: 'Workspace tree'});
  // "ring" now matches both the Ring gear component and its assembly document's
  // component list, plus ancestors — so the selectable instance stays reachable.
  await expect(tree.getByRole('treeitem')).toHaveCount(6);
  await expect(page.locator('#assembly-node-doc-ring-part')).toBeVisible();
  await expect(page.locator('#assembly-node-doc-sun-part')).toHaveCount(0);
  await page.getByTestId('parts-list-row-ring-gear').click();
  await expectSharedSelection(page, 'Ring gear');
  await page.getByTestId('tree-search').fill('');
  // workspace + 2 folders + 3 documents + 9 component rows under the assembly.
  await expect(tree.getByRole('treeitem')).toHaveCount(15);
  // The open assembly document stays selected in the workspace tree.
  await expect(page.locator('#assembly-node-doc-assembly')).toHaveCount(1);
  await expect(page.getByTestId('selection-name')).toHaveText('Ring gear');
});

test('folders expand, create, rename and survive a reload', async ({page}) => {
  await openWorkspace(page);
  const tree = page.getByRole('tree', {name: 'Workspace tree'});

  // Chevron collapses and re-expands without changing the selection.
  await page.getByTestId('chevron-folder-drivetrain').click();
  await expect(page.locator('#assembly-node-doc-assembly')).toHaveCount(0);
  await page.getByTestId('chevron-folder-drivetrain').click();
  await expect(page.locator('#assembly-node-doc-assembly')).toBeVisible();

  // Right click opens the contextual menu; left click does not.
  const folderLabel = page.locator('#assembly-node-folder-drivetrain');
  await folderLabel.click();
  await expect(page.getByTestId('context-menu')).toHaveCount(0);
  await folderLabel.click({button: 'right'});
  const menu = page.getByTestId('context-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  for (const label of ['New folder', 'Rename folder', 'Delete folder and contents…']) {
    await expect(menu.getByRole('menuitem', {name: label})).toBeVisible();
  }

  // Create a nested folder via the menu.
  page.once('dialog', (dialog) => dialog.accept('Bearing stack'));
  await menu.getByRole('menuitem', {name: 'New folder'}).click();
  const created = page.getByRole('treeitem').filter({hasText: 'Bearing stack'});
  await expect(created).toHaveCount(1);

  // Rename it.
  await page.locator('#assembly-node-folder-drivetrain').click({button: 'right'});
  page.once('dialog', (dialog) => dialog.accept('Bearing stack A'));
  await page.getByTestId('context-menu').getByRole('menuitem', {name: 'Rename folder'}).click();
  await expect(page.getByRole('treeitem').filter({hasText: 'Bearing stack A'})).toHaveCount(1);

  // Reload: edits persist through versioned localStorage.
  await page.reload();
  await openWorkspace(page);
  await expect(page.getByRole('treeitem').filter({hasText: 'Bearing stack A'})).toHaveCount(1);
  const stored = await page.evaluate(() => localStorage.getItem('vulund.workspaces.v1'));
  expect(stored).toContain('"schemaVersion":1');
  expect(stored).toContain('Bearing stack A');
  await tree.getByRole('treeitem');
});

test('right click opens the row menu while left click selects or expands', async ({page}) => {
  await openWorkspace(page);

  // Left click on a folder toggles expansion and opens no menu.
  const folder = page.locator('#assembly-node-folder-drivetrain');
  await folder.click();
  await expect(page.getByTestId('context-menu')).toHaveCount(0);
  await expect(page.locator('#assembly-node-doc-assembly')).toHaveCount(0); // collapsed
  await folder.click();
  await expect(page.locator('#assembly-node-doc-assembly')).toBeVisible(); // re-expanded

  // Right click opens the menu without collapsing the folder.
  await folder.click({button: 'right'});
  const menu = page.getByTestId('context-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  await expect(page.locator('#assembly-node-doc-assembly')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('context-menu')).toHaveCount(0);

  // Documents: left click still opens/selects, right click leaves it closed.
  await page.locator('#assembly-node-doc-assembly').click();
  await expect(page.getByTestId('context-menu')).toHaveCount(0);
  await expect(page.getByTestId('selection-assembly')).toBeVisible();
  await page.locator('#assembly-node-doc-assembly').click({button: 'right'});
  await expect(page.getByTestId('context-menu')).toHaveCount(0);

  // Workspace row: left click collapses (no menu), right click opens the menu.
  const workspace = page.locator('#assembly-node-ws-demo');
  await workspace.click();
  await expect(page.getByTestId('context-menu')).toHaveCount(0);
  await workspace.click({button: 'right'});
  await expect(page.getByTestId('context-menu')).toBeVisible();
  await expect(page.getByTestId('context-menu').getByRole('menuitem', {name: 'New folder'})).toBeVisible();
  await page.keyboard.press('Escape');
});

test('the sidebar help text describes the right-click interaction it actually has', async ({page}) => {
  await openWorkspace(page);
  const footnote = page.locator('.workspace-panel .panel-footnote');
  await expect(footnote).toBeVisible();
  const copy = (await footnote.innerText()).toLowerCase();
  expect(copy).toContain('right click');
  expect(copy).toContain('shift+f10');
  expect(copy).not.toContain('click a folder name');

  // The copy matches behaviour: right click opens, left click does not.
  const folder = page.locator('#assembly-node-folder-drivetrain');
  await folder.click({button: 'right'});
  await expect(page.getByTestId('context-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await folder.click();
  await expect(page.getByTestId('context-menu')).toHaveCount(0);

  // The actions button's tooltip points at the right-click alternative.
  await expect(page.getByTestId('folder-actions-folder-drivetrain')).toHaveAttribute(
    'title',
    /right-click/i,
  );
});

test('the folder menu is reachable from the keyboard', async ({page}) => {
  await openWorkspace(page);
  const folder = page.locator('#assembly-node-folder-drivetrain');
  await folder.focus();
  // The ContextMenu key and Shift+F10 both open the row menu.
  await page.keyboard.press('Shift+F10');
  await expect(page.getByTestId('context-menu')).toBeVisible();
  await expect(page.getByTestId('context-menu').getByRole('menuitem', {name: 'New folder'})).toBeVisible();
  await page.keyboard.press('Escape');

  // The explicit actions button remains a mouse/keyboard alternative.
  await page.getByTestId('folder-actions-folder-drivetrain').click();
  await expect(page.getByTestId('context-menu')).toBeVisible();
});

test('deleting a folder explains the destructive action and asks first', async ({page}) => {
  await openWorkspace(page);
  await page.locator('#assembly-node-folder-drivetrain').click({button: 'right'});
  let prompt = '';
  let accepted = false;
  page.once('dialog', (dialog) => {
    prompt = dialog.message();
    accepted = true;
    dialog.dismiss();
  });
  await page.getByTestId('context-menu').getByRole('menuitem', {name: 'Delete folder and contents…'}).click();
  await expect.poll(() => accepted).toBe(true);
  expect(prompt).toContain('Delete folder “Drivetrain”');
  expect(prompt).toContain('document');
  // Dismissed: nothing is orphaned or removed.
  await expect(page.locator('#assembly-node-doc-assembly')).toBeVisible();
});

test('new workspace can be created from the Workspaces title', async ({page}) => {
  await openWorkspace(page);
  // A recognizable Plus in the Workspaces header creates a workspace.
  const addButton = page.getByRole('button', {name: 'New workspace'});
  await expect(addButton).toBeVisible();
  await expect(addButton.locator('svg')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept('Shop 2'));
  await addButton.click();
  const item = page.getByRole('treeitem').filter({hasText: 'Shop 2'});
  await expect(item).toHaveCount(1);
  await page.getByRole('treeitem').filter({hasText: 'Shop 2'}).locator('.tree-item').click({button: 'right'});
  await expect(page.getByTestId('context-menu')).toBeVisible();
  await expect(page.getByTestId('context-menu').getByRole('menuitem', {name: 'Delete workspace and contents…'})).toBeVisible();
});

test('sidebar resizes by pointer and keyboard and persists the width', async ({page}) => {
  await openWorkspace(page);
  const resizer = page.getByTestId('sidebar-resizer');
  const start = (await resizer.boundingBox())!;
  const rail = page.getByRole('complementary', {name: 'Workspace structure'});
  const startWidth = (await rail.boundingBox())!.width;

  // Pointer drag to the right widens the rail.
  await page.mouse.move(start.x + 3, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 83, start.y + start.height / 2, {steps: 10});
  await page.mouse.up();
  const wide = (await rail.boundingBox())!.width;
  expect(wide).toBeGreaterThan(startWidth + 40);

  // Keyboard resizing with arrows and Home/End clamps to sensible bounds.
  await resizer.focus();
  await page.keyboard.press('Home');
  await expect.poll(async () => (await rail.boundingBox())!.width).toBeLessThan(wide);
  await page.keyboard.press('End');
  await expect.poll(async () => (await rail.boundingBox())!.width).toBeGreaterThan(200);
  const maxWidth = (await rail.boundingBox())!.width;
  expect(maxWidth).toBeLessThanOrEqual(440.5);
  const ariaNow = Number(await resizer.getAttribute('aria-valuenow'));
  expect(Math.abs(ariaNow - maxWidth)).toBeLessThan(12);

  // Width persists across reload.
  await page.reload();
  await openWorkspace(page);
  const persisted = (await page.getByRole('complementary', {name: 'Workspace structure'}).boundingBox())!.width;
  expect(Math.abs(persisted - maxWidth)).toBeLessThan(3);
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

  const left = (await page.getByRole('complementary', {name: 'Workspace structure'}).boundingBox())!;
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
