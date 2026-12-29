// Manual comparison with the deployed Expo Web, using a new anonymous profile.
import { chromium } from '@playwright/test';
const browser = await chromium.launch({channel:'chrome'});
try {
  const page = await browser.newPage();
  const response = page.waitForResponse(r => r.url().endsWith('/station/node01') && r.ok());
  await page.goto('https://180.93.207.78/');
  const data = await (await response).json();
  console.log(Object.keys(data.latest ?? {}), Object.keys(data.forecasts[0] ?? {}),data.hourly);
  await page.getByText('Hôm nay',{exact:true}).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:900});
    await page.waitForTimeout(800);
    await page.screenshot({path:'../../docs/v2/screens/before-'+width+'.png'});
  }
} finally { await browser.close() }
