import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import assert from 'node:assert/strict';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read=f=>readFileSync(f,'utf8');
const d='docs/v2/';
const status=JSON.parse(read(d+'status.json'));
const tasks=[...read(d+status.plan).matchAll(/^- \[([ x])\] (T\d{3}) /gm)];
assert.equal(new Set(tasks.map(m=>m[2])).size,16,'Missing tasks');
assert.equal(tasks.length,16,'Duplicate tasks');
for(const [,mark,id] of tasks){
  assert.equal(status.done.includes(id),mark==='x','Status mismatch: '+id);
  assert.equal(Object.hasOwn(status.pending,id),mark===' ','Pending mismatch: '+id);
}
const handoff=[...read(d+status.plan).matchAll(/^- \[([ x])\] (AUTH-0[12]|HANDOFF):/gm)];
assert.deepEqual(handoff.map(m=>m[2]).sort(),['AUTH-01','AUTH-02','HANDOFF']);
for(const [,mark,id] of handoff){
  assert.ok(Object.hasOwn(status.handoff,id),'Missing handoff status: '+id);
  assert.equal(status.handoff[id]==='done',mark==='x','Handoff mismatch: '+id);
  assert.ok(read(d+status.log).includes(id),'Missing log entry: '+id);
}
for(const path of ['README.md','AGENTS.md','apps/api/README.md','apps/web/README.md',...['plan','research','progress','baseline','jobs','release','data-audit','production'].map(f=>d+f+'.md')]){
  for(const [,ref] of read(path).matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)){
    if(!ref.startsWith('http'))assert.ok(existsSync(resolve(dirname(path),ref)),path+' → '+ref);
  }
}
console.log('OK:',status.done.length,'/ 16 tasks closed. Pending:',Object.keys(status.pending).join(', '));
console.log('Handoff:',handoff.filter(m=>m[1]==='x').length,'/ 3');
console.log('Next:',status.next);
