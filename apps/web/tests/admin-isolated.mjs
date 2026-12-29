// Full local Next → FastAPI check with a disposable account database, never the user's.
import './check-local-api.mjs';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,unlink,rmdir} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';

for(const port of [3000,8100]){
  const probe=createServer().listen(port,'127.0.0.1');
  await once(probe,'listening');
  probe.close();
  await once(probe,'close');
}
const dir=await mkdtemp(join(tmpdir(),'nhiptho-test-'));
const database=join(dir,'test.sqlite3');
const env={...process.env,APP_ENV:'local',AUTH_SQLITE:database,
  STATION_ORIGIN:process.env.STATION_ORIGIN||'https://180.93.207.78'};
delete env.AUTH_DSN;
delete env.STATION_DSN;
const python=process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python';
const api=spawn(python,['-m','uvicorn','apps.api.app.main:app','--host','127.0.0.1','--port','8100','--no-proxy-headers'],{cwd:'../..',env,stdio:'inherit'});
const web=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3000'],{stdio:'inherit'});
const base='http://127.0.0.1:3000';
const account='demo-test';
const password=randomBytes(26).toString('hex');
try{
  let ready=false;
  for(let i=0;i<100;i++){
    await sleep(250);
    assert.ok([web,api].every(child=>child.exitCode===null),'Server stopped');
    try{
      if((await fetch('http://127.0.0.1:8100/api/v1/health')).ok&&(await fetch(base+'/admin')).ok){ready=true;break}
    }catch{}
  }
  assert.ok(ready);
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(base+'/admin');
    await page.getByLabel('Nhập lại mật khẩu').waitFor();
    if(process.argv.includes('--screens')){
      await page.evaluate(()=>document.fonts.ready);
      for(const width of [1360,390]){
        await page.setViewportSize({width,height:900});
        await page.screenshot({path:'../../docs/v2/screens/setup-'+width+'.png'});
      }
    }
    await page.getByLabel('Tên đăng nhập hoặc email').fill(account);
    await page.getByLabel('Mật khẩu',{exact:true}).fill(password);
    await page.getByLabel('Nhập lại mật khẩu').fill(password);
    await page.getByRole('button',{name:'Tạo tài khoản'}).click();
    await page.getByText('Đăng xuất').waitFor();
    await page.getByText('Đăng xuất').click();
    await page.getByRole('button',{name:'Đăng nhập',exact:true}).waitFor();
    if(process.argv.includes('--screens')){
      await page.setViewportSize({width:1360,height:900});
      await page.screenshot({path:'../../docs/v2/screens/admin-login.png'});
    }
    console.log('PASS: local first-run setup and redirect');
  }finally{await browser.close()}
  const live=spawn(process.execPath,['tests/admin-live.mjs',...process.argv.slice(2)],{
    stdio:'inherit',env:{...process.env,NT_TEST_LOGIN:account,NT_TEST_PASSWORD:password,NT_TEST_OTP:''}
  });
  const [status]=await once(live,'exit');
  assert.equal(status,0);
}finally{
  await Promise.all([web,api].map(async child=>{
    if(child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped}
  }));
  await unlink(database).catch(e=>{if(e.code!=='ENOENT')throw e});
  await rmdir(dir);
}
