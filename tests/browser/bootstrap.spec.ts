import {test,expect} from '@playwright/test';
test('product frontend and API start',async({page,request})=>{
  const health=await request.get('http://127.0.0.1:8787/healthz');
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toEqual({status:'ok',service:'vulund-api'});
  await page.goto('/');await expect(page.getByRole('heading',{name:'Vulund',exact:true})).toBeVisible();
});
