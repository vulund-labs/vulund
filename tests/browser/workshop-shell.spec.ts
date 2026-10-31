import {test,expect} from '@playwright/test';

const API = 'http://127.0.0.1:8787';

test('workshop shell navigates the demo hierarchy by click and keyboard',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Vulund',exact:true})).toBeVisible();
  await expect(page.getByTestId('work-heading')).toHaveText('DEMO workspace');
  await expect(page.getByRole('navigation',{name:'Storage'})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Storage'}).getByText('DEMO content only')).toBeVisible();

  const tree=page.getByRole('tree',{name:'Demo workspace hierarchy'});
  await expect(tree.getByRole('treeitem')).toHaveCount(4);
  for(const label of ['Workspace','Project','Assembly','Part']){
    await expect(tree.getByRole('treeitem').filter({hasText:label}).first()).toBeVisible();
  }

  const partItem=tree.getByRole('treeitem',{name:/DEMO · Mount plate/});
  await partItem.getByRole('button').click();
  await expect(page.getByTestId('work-heading')).toHaveText('DEMO · Mount plate');
  await expect(page.getByTestId('work-summary')).toContainText('Sample part row');
  await expect(partItem).toHaveAttribute('aria-selected','true');

  // Keyboard: Home returns to the workspace, End jumps to the deepest part.
  await page.locator('#nav-item-part-plate').focus();
  await page.keyboard.press('Home');
  await expect(page.getByTestId('work-heading')).toHaveText('DEMO workspace');
  await expect(page.locator('#nav-item-ws-demo')).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByTestId('work-heading')).toHaveText('DEMO · Mount plate');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('work-heading')).toHaveText('DEMO · Mount assembly');

  // A single element is the tab stop in the roving tree.
  await expect(page.locator('.tree-item[tabindex="0"]')).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Upload drawing (planned)'})).toBeDisabled();
});

test('shows the real planned capabilities from the Go API',async({page,request})=>{
  const apiResponse=await request.get(`${API}/api/v1/capabilities`);
  expect(apiResponse.status()).toBe(200);
  expect(await apiResponse.json()).toMatchObject({
    schemaVersion:1,
    service:'vulund-api',
    capabilities:[
      {id:'step-analysis',state:'planned'},
      {id:'dxf-analysis',state:'planned'},
      {id:'quoting',state:'planned'},
      {id:'nesting',state:'planned'},
      {id:'exports',state:'planned'},
    ],
  });

  await page.goto('/');
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API available · vulund-api v1');
  const list=page.getByRole('list',{name:'Planned capabilities'});
  await expect(list.getByRole('listitem')).toHaveCount(5);
  for(const id of ['step-analysis','dxf-analysis','quoting','nesting','exports']){
    await expect(list.locator('code',{hasText:id})).toBeVisible();
  }
  await expect(list.getByText('planned')).toHaveCount(5);
  await expect(page.getByTestId('outputs-empty-state')).toContainText('No outputs yet');
});

test('reports an API failure and recovers on retry',async({page})=>{
  let failApi=true;
  await page.route('**/api/v1/capabilities',async route=>{
    if(failApi){await route.abort('connectionrefused');return;}
    await route.continue();
  });
  await page.goto('/');
  const error=page.getByTestId('api-error');
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API unavailable');
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute('role','alert');
  await expect(error).toContainText('could not be reached');
  await expect(page.getByRole('list',{name:'Planned capabilities'})).toHaveCount(0);

  failApi=false;
  await page.getByRole('button',{name:'Retry connection'}).click();
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API available · vulund-api v1');
  await expect(page.getByTestId('api-error')).toHaveCount(0);
  await expect(page.getByRole('list',{name:'Planned capabilities'}).getByRole('listitem')).toHaveCount(5);
});

test('surfaces a server error status and retries to success',async({page})=>{
  let healthy=false;
  await page.route('**/api/v1/capabilities',async route=>{
    if(!healthy){await route.fulfill({status:503,contentType:'application/json',body:'{"error":"unavailable"}'});return;}
    await route.continue();
  });
  await page.goto('/');
  await expect(page.getByTestId('api-error')).toContainText('HTTP 503');

  healthy=true;
  await page.getByRole('button',{name:'Retry connection'}).click();
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API available · vulund-api v1');
});

test('remains usable at a narrow viewport',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Vulund',exact:true})).toBeVisible();
  const tree=page.getByRole('tree',{name:'Demo workspace hierarchy'});
  await tree.getByRole('button',{name:/DEMO · Mount assembly/}).click();
  await expect(page.getByTestId('work-heading')).toHaveText('DEMO · Mount assembly');
  await expect(page.getByTestId('api-status')).toHaveText('Vulund API available · vulund-api v1');

  const partButton=tree.getByRole('button',{name:/DEMO · Mount plate/});
  await partButton.focus();
  const box=await partButton.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x+box!.width).toBeLessThanOrEqual(390);

  // The three panels stack in a single column instead of overflowing sideways.
  const storage=await page.getByRole('navigation',{name:'Storage'}).boundingBox();
  const work=await page.getByTestId('work-heading').boundingBox();
  expect(storage).not.toBeNull();
  expect(work).not.toBeNull();
  expect(work!.y).toBeGreaterThan(storage!.y+storage!.height-1);
  await page.screenshot({path:'.local/evidence/workshop-shell-narrow.png',fullPage:true});
});
