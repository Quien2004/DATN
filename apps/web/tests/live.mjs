import {chromium} from '@playwright/test';
const browser=await chromium.launch({channel:'chrome'});
try{
  const page=await browser.newPage();
  page.on('pageerror',e=>console.error(e.message));
  const dust=page.waitForResponse(r=>r.url().endsWith('/dust'));
  const read=page.waitForResponse(r=>r.url().endsWith('/snapshot'));
  await page.goto('http://127.0.0.1:3000/');
  const r=await read;
  if(!r.ok())throw Error('Snapshot '+r.status());
  const snap=await r.json();
  await page.locator('.bars button').first().waitFor({timeout:8000});
  await page.evaluate(()=>document.fonts.ready);
  const event=await (await dust).json();
  const latest=[snap.latest,event.latest].filter(Boolean).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time))[0];
  if(latest)await page.waitForFunction(aqi=>document.querySelector("[data-testid=aqi]")?.textContent===String(aqi),latest.aqi,{timeout:4000});
  console.log(snap.latest?.time, snap.forecasts.length, await page.getByTestId('aqi').innerText());
  for (const width of [360,390,768,1440]){
    await page.setViewportSize({width,height:900});
    await page.waitForTimeout(400);
    await page.screenshot({path:'../../docs/v2/screens/river-'+width+'.png',fullPage:width>1020});
  }
  await page.getByText('Xem chi tiết').click();
  console.log('Forecast rows',await page.locator('.hours button').count());
  await page.getByRole('button',{name:'Lịch sử'}).click();
  await page.locator('tbody tr').first().waitFor({timeout:10000});
  console.log('History rows',await page.locator('tbody tr').count());
}finally{await browser.close()}
