import {test,expect} from '@playwright/test';

test('Đăng ký và hủy push bằng dịch vụ giả lập, không gửi ra ngoài',async({page})=>{
  await page.route('**/api/v1/stations/**',r=>r.fulfill({json:{latest:null,status:'normal',forecasts:[]}}));
  await page.addInitScript(()=>{
    Notification.requestPermission=async()=>'granted';
    let subscribed=false;
    const mock={endpoint:'https://example.invalid/push',toJSON:()=>({endpoint:mock.endpoint}),unsubscribe:async()=>{subscribed=false;return true}};
    const manager={getSubscription:async()=>subscribed?mock:null,subscribe:async()=>{subscribed=true;return mock}};
    Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>({}),ready:Promise.resolve({pushManager:manager})}});
  });
  const calls:string[]=[];
  await page.route('**/station/push/*',async r=>{
    calls.push(r.request().method()+' '+r.request().url().split('/').at(-1));
    await r.fulfill({json:{key:[1,2,3]}});
  });
  await page.goto('/#inbox');
  await page.getByRole('button',{name:'Bật thông báo'}).click();
  await page.getByRole('button',{name:'Tắt thông báo'}).click();
  await expect(page.getByRole('button',{name:'Bật thông báo'})).toBeEnabled();
  expect(calls).toEqual(['GET key','POST subscribe','POST remove']);
});
