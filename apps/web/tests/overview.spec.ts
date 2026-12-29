import { test, expect, type Page } from '@playwright/test';

const hour=3600000;

test('Giao diện sáng/tối, bàn phím và giờ dự báo bị thiếu',async({page})=>{
  const {feed}=await mock(page);
  feed.forecasts.splice(3,1);
  await page.goto('/');
  await page.getByRole('button',{name:'Chế độ sáng'}).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.getByRole('button',{name:'Chế độ tối'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('.plot svg g')).toHaveCount(2);
  await page.locator('.bars button').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.legend')).toContainText('AQI 51');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.legend')).toContainText('AQI 50');
  await page.getByRole('button',{name:'PM2.5',exact:true}).click();
  await expect(page.locator('.legend')).toContainText('µg/m³');
});
async function mock(page:Page) {
  const now=Date.now();
  const latest={time:new Date(now).toISOString(),pm25:8,pm10:18,aqi:44,temp:null,hum:76};
  const feed={latest,hourly:{time:new Date(now-hour).toISOString(),aqi:50},
    forecasts:Array.from({length:24},(_,i)=>({time:new Date(now+(i+1)*hour).toISOString(),issued:new Date(now).toISOString(),band:50+i,pm:10+i,horizon:i+1})),
    history:[]};
  let failed=false, alert=false;
  await page.route('**/api/v1/stations/node01/*', r=>failed?r.fulfill({status:503}):r.fulfill({json:r.request().url().endsWith('/dust')?{latest,status:alert?'alert':'normal',time:latest.time}:feed}));
  return {feed, fail:(v:boolean)=>failed=v, alert:()=>alert=true};
}

for(const width of [360,390,768,1440]){
  test('Bố cục '+width,async({page})=>{
    await page.setViewportSize({width,height:900});
    await mock(page);await page.goto('/');
    await expect(page.getByTestId('aqi')).toHaveText('44');
    await expect(page.getByText('µg/m³').first()).toBeVisible();
    await expect(page.getByText('—').first()).toBeVisible();
    await page.evaluate(()=>document.fonts.ready);
    for(const size of ['100%','125%']){
      const overflow=await page.evaluate(s=>{document.documentElement.style.fontSize=s;return document.documentElement.scrollWidth>innerWidth},size);
      expect(overflow).toBe(false);
    }
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toBeVisible();
  });
}
test('Cảnh báo, mất mạng, thử lại và hết hạn',async({page})=>{
  const mockApi=await mock(page);mockApi.alert();await page.goto('/');
  await expect(page.getByRole('alert').filter({hasText:'Bụi cao'})).toContainText('Bụi cao');
  mockApi.fail(true);await page.getByRole('button',{name:'Làm mới'}).click();
  await expect(page.getByTestId('aqi')).toHaveText('—');
  mockApi.fail(false);mockApi.feed.forecasts.forEach(f=>f.issued=new Date(Date.now()-3*hour).toISOString());
  await page.getByRole('button',{name:'Thử lại'}).click();
  await expect(page.getByTestId('aqi')).toHaveText('44');
  await expect(page.getByText(/Dự báo đã cũ/)).toBeVisible();
});
test('Chỉ dùng mẫu mới nhất, không lấy số đo đã cũ',async({page})=>{
  const {feed}=await mock(page);feed.latest.time=new Date(Date.now()-130000).toISOString();
  await page.goto('/');await expect(page.getByText('Chờ dữ liệu mới')).toBeVisible();
  await expect(page.getByTestId('aqi')).toHaveText('—');
});

test('Mẫu cảnh báo mới hơn snapshot, đổi đơn vị, lịch sử có khoảng trống',async({page})=>{
  await mock(page);
  await page.route('**/node01/dust',r=>r.fulfill({json:{status:'normal',latest:{time:new Date().toISOString(),aqi:67,pm25:17.5}}}));
  await page.route('**/node01/history?*',r=>{
    const day=new URL(r.request().url()).searchParams.get('day');
    const start=Date.parse(day+'T00:00:00+07:00');
    return r.fulfill({json:{day,history:[[start,1],[start+60000,2],[start+600000,5]],chart:[[start,1,6,null]]}});
  });
  await page.goto('/');
  await expect(page.getByTestId('aqi')).toHaveText('67');
  await page.getByRole('button',{name:'PM2.5',exact:true}).click();
  await expect(page.getByText('Nồng độ PM2.5 dự báo (µg/m³)')).toBeVisible();
  await page.getByText('Xem chi tiết').click();
  await expect(page.locator('.hours button')).toHaveCount(24);
  await page.getByRole('button',{name:'Lịch sử'}).click();
  await expect(page.locator('.history path')).toHaveAttribute('d',/^M.+L.+M/);
});
