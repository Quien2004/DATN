// Own a fresh Next process for each suite. Never test a stale preview server.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

const port='3131';
const run=(args)=>spawn(process.execPath,args,{stdio:'inherit'});
const server=run(['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',port]);
try {
  let ready=false;
  for(let n=0;n<100&&!ready;n++){
    await delay(200);
    if(server.exitCode!==null)throw Error('Next exited before tests');
    try {ready=(await fetch('http://127.0.0.1:'+port,{signal:AbortSignal.timeout(1000)})).ok}
    catch { /* wait for a successful HTTP response */ }
  }
  if(!ready||server.exitCode!==null)throw Error('Next not ready');
  const test=run(['node_modules/@playwright/test/cli.js','test',...process.argv.slice(2)]);
  const [code]=await once(test,'exit');
  process.exitCode=code??1;
} finally {
  if(server.exitCode===null)server.kill();
}
