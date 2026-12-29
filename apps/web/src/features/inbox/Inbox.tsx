import {Bell} from 'lucide-react';
import {updateInbox,forecastMessage,fullDate,clock} from '@domain';
import {list,useLocal,type Notice} from '@/lib/storage';
import type {Station} from '../air-quality/useStation';
import {Push} from './Push';
import {useEffect} from 'react';

export function useInbox(s:Station){
  const inbox=useLocal<Notice[]>('inbox-v1',[],list<Notice>);
  useEffect(()=>{
    if(!inbox.ready||!s.now)return;
    let rows=inbox.data;
    function receive(item:Notice){rows=updateInbox(rows,{type:'receive',item})}
    if(s.alert&&s.dust?.time){
      const at=Date.parse(s.dust.time);
      if(!rows.some(r=>r.id.startsWith('dust-')&&Math.abs(r.at-at)<60000))
        receive({id:'dust-'+at,at,title:s.alert,body:'Thanh Khê, Đà Nẵng',read:false});
    }
    for(const f of s.forecast){
      if(f.band<=100||Date.parse(f.time)-s.now>10800000)continue;
      const msg=forecastMessage(f,false);
      receive({...msg,id:msg.data.uid,at:s.now,read:false});
    }
    if(rows!==inbox.data)inbox.save(rows);
  },[inbox.ready,s.now,s.alert,s.snap]);
  return inbox;
}
export function Inbox({inbox,now}:{inbox:ReturnType<typeof useInbox>;now:number}){
  const rows=inbox.data.filter(n=>!n.deleted&&n.at<=now);
  return <section className="card tool">
    <div className="card-title"><h2><Bell/> Hộp thư</h2><button disabled={!rows.length} onClick={()=>{if(confirm('Xóa các thông báo đã nhận?'))inbox.save(updateInbox(inbox.data,{type:'clear',now}))}}>Xóa tất cả</button></div>
    <Push/>
    {!rows.length&&<p>Chưa có thông báo.</p>}
    {rows.map(n=><div key={n.id} className="item"><div>{!n.read&&'● '}<b>{n.title}</b><p>{n.body} · {clock(n.at)} {fullDate(n.at)}</p></div>
      <button onClick={()=>inbox.save(updateInbox(inbox.data,{type:'read',id:n.id,read:!n.read}))}>{n.read?'Đánh dấu chưa đọc':'Đánh dấu đã đọc'}</button>
      <button onClick={()=>inbox.save(updateInbox(inbox.data,{type:'delete',id:n.id}))}>Xóa</button></div>)}
    {inbox.error&&<p role="alert">{inbox.error}</p>}
  </section>
}
