import './check-local-api.mjs';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:3000';
const account=process.env.NT_TEST_LOGIN;
const password=process.env.NT_TEST_PASSWORD;
assert.ok(account&&password,'Cần tài khoản thử NT_TEST_LOGIN và NT_TEST_PASSWORD.');
assert.equal((await fetch(base+'/api/v1/admin/metrics')).status,401);
const browser=await chromium.launch({channel:'chrome'});
try{
 const page=await browser.newPage();
 page.setDefaultTimeout(8000);
 await page.goto(base+'/admin');
 await page.getByLabel('Tên đăng nhập hoặc email').fill(account);
 await page.getByLabel('Mật khẩu',{exact:true}).fill(password);
 if(process.env.NT_TEST_OTP)await page.getByLabel(/Mã xác thực/).fill(process.env.NT_TEST_OTP);
 await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
 await page.getByText('Đánh giá mô hình').waitFor();
 const cookie=(await page.context().cookies()).find(c=>c.name==='nt_local_session');
 assert.ok(cookie?.httpOnly&&cookie.sameSite==='Strict');
 await page.reload();
 await page.locator('#metrics tbody tr').first().waitFor();
 const rows=await page.locator('#metrics tbody tr').count();
 assert.ok(rows>0);
 await page.locator('section').filter({hasText:'Thực đo và dự báo'}).locator('tbody tr').first().waitFor();
 const hourly=page.locator('#hourly');
 await hourly.locator('tbody tr').first().waitFor({timeout:15000});
 const visible=await hourly.locator('tbody tr').count();
 const download=page.waitForEvent('download');
 await page.getByText('Tải CSV theo bộ lọc').click();
 const csv=await readFile(await (await download).path(),'utf8');
 assert.equal(csv.trim().split(/\r?\n/).length,visible+1);
 if((await hourly.locator('.source').innerText()).includes('API trạm')){
   assert.equal(csv.trim().split(/\r?\n/)[0],'hour,minutes,pm25,gap');
 }
 console.log('Hourly table and CSV:',visible,'rows');
 if(process.argv.includes('--screens')){
   await page.evaluate(()=>document.fonts.ready);
   for(const width of [1360,390]){
     await page.setViewportSize({width,height:900});
     await page.screenshot({path:'../../docs/v2/screens/admin-'+width+'.png'});
   }
 }
 console.log('PASS: denied anonymous access; authenticated metrics:',rows,'rows. Station history loaded.');
 await page.getByText('Đăng xuất').click();
 await page.getByLabel('Tên đăng nhập hoặc email').waitFor();
 assert.equal((await page.request.get(base+'/api/v1/admin/metrics')).status(),401);
 assert.equal((await page.request.get(base+'/api/v1/admin/metrics',{headers:{Cookie:cookie.name+'='+cookie.value}})).status(),401);
 console.log('PASS: reload, sign-out, cookie revocation.');
} finally{await browser.close()}
