// Run in the foreground. Ctrl+C stops only the processes we started.
import {spawn} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const python=process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python';
const web='apps/web', next='node_modules/next/dist/bin/next';
const envFile='apps/api/.env.local';
const children=new Set();
function stop(){
  for(const child of children)if(child.exitCode===null)child.kill();
}
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
process.once('exit',stop);

function launch(command,args,cwd=root){
  const child=spawn(command,args,{cwd,stdio:'inherit',windowsHide:true});
  children.add(child);
  child.once('exit',()=>children.delete(child));
  return child;
}
async function ensurePort(port){
  const probe=createServer();
  probe.listen(port,'127.0.0.1');
  try{await once(probe,'listening')}
  catch{throw Error('Cổng '+port+' đang được dùng. Kiểm tra phiên đang chạy; không tự dừng tiến trình khác.')}
  finally{probe.close()}
}
async function ready(port,path,child){
  for(let i=0;i<80;i++){
    if(child.exitCode!==null||child.killed)break;
    try{
      const response=await fetch('http://127.0.0.1:'+port+path,{signal:AbortSignal.timeout(1000)});
      if(response.ok)return;
    }catch{}
    await sleep(250);
  }
  throw Error('Không khởi động được dịch vụ ở cổng '+port);
}

async function main(){
  if(!existsSync(python)||!existsSync(web+'/'+next))throw Error('Thiếu .venv hoặc gói Web. Xem README.md.');
  await ensurePort(3000);
  await ensurePort(8100);
  const local=existsSync(envFile)?readFileSync(envFile,'utf8'):'';
  if(process.env.APP_ENV==='production'||/^APP_ENV\s*=\s*["']?production/m.test(local)){
    throw Error('Đây là lệnh chạy cá nhân, không dùng để triển khai production.');
  }
  process.env.APP_ENV='local';
  if(!process.env.STATION_DSN&&!process.env.STATION_ORIGIN&&!/^STATION_(DSN|ORIGIN)=/m.test(local)){
    process.env.STATION_ORIGIN='https://180.93.207.78';
  }
  process.env.STATION_API='http://127.0.0.1:8100';
  process.env.ADMIN_API=process.env.STATION_API;
  const build=launch(process.execPath,[next,'build'],web);
  const [code]=await once(build,'exit');
  if(code!==0)throw Error('Build Next.js không thành công.');
  const api=launch(python,['-m','uvicorn','apps.api.app.main:app','--host','127.0.0.1','--port','8100','--no-proxy-headers',...(local?['--env-file',envFile]:[])]);
  await ready(8100,'/api/v1/health',api);
  const ui=launch(process.execPath,[next,'start','-H','127.0.0.1','-p','3000'],web);
  await ready(3000,'/',ui);
  console.log('Web http://127.0.0.1:3000 · Quản trị /admin · Ctrl+C để dừng.');
  const [status]=await Promise.race([once(api,'exit'),once(ui,'exit')]);
  process.exitCode=status??0;
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(stop);
