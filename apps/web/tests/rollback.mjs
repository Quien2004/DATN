// Loopback rehearsal. Never writes to the station or production reverse proxy.
import {createServer,request} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';

const dist=resolve('../../mobile/dist');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.png':'image/png','.ttf':'font/ttf','.webmanifest':'application/manifest+json'};
let next=false;
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(req.method!=='GET')return res.writeHead(405).end();
  if(path.startsWith('/station/')){
    // Expo compatibility fixture: no real push service or device data.
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    return res.end(JSON.stringify({latest:null,forecasts:[],history:[],status:'unavailable'}));
  }
  if(next){
    const proxy=request({hostname:'127.0.0.1',port:3000,path:req.url,headers:req.headers},r=>{
      res.writeHead(r.statusCode,r.headers);r.pipe(res);
    });
    proxy.on('error',()=>res.writeHead(502).end());proxy.end();return;
  }
  const file=resolve(dist,path==='/'?'index.html':'.'+decodeURIComponent(path));
  if(!file.startsWith(dist+sep))return res.writeHead(403).end();
  try{
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
    res.end(bytes);
  }catch{res.writeHead(404).end()}
});
const browser=await chromium.launch({channel:'chrome'});
try{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const page=await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  await page.goto(origin);
  await page.getByText('Hôm nay',{exact:true}).first().waitFor();
  await page.evaluate(()=>{
    localStorage.setItem('@nhiptho/profile',JSON.stringify({name:'Hồ sơ thử',outings:[],saved:true}));
    localStorage.setItem('@nhiptho/chat',JSON.stringify([{text:'Hội thoại thử',at:Date.now()}]));
  });
  next=true;
  await page.goto(origin+'/?v=2#profile');
  const field=page.getByLabel('Tên hiển thị');
  await page.waitForFunction(()=>document.querySelector('input[maxlength="60"]')?.value==='Hồ sơ thử');
  await field.fill('Sau chuyển đổi');
  await page.getByRole('button',{name:'Trợ lý',exact:true}).click();
  await page.getByText('Hội thoại thử').waitFor();
  next=false;
  await page.goto(origin+'/?rollback=1');
  await page.getByText('Hôm nay',{exact:true}).first().waitFor();
  await page.getByText('Hỏi trợ lý',{exact:true}).first().click();
  await page.getByText('Hội thoại thử').first().waitFor();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('@nhiptho/profile')).name),'Sau chuyển đổi');
  assert.deepEqual(errors,[]);
  console.log('PASS: Expo Web → Next.js → Expo Web, same origin, profile and chat retained.');
}finally{await browser.close();server.closeAllConnections();server.close()}
