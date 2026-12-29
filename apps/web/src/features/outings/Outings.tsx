import {useState} from 'react';
import {CalendarDays} from 'lucide-react';
import {upcoming,saveOuting,fullDate,exposureSummary} from '@domain';
import {type ProfileStore,type Outing,type Entry,list,useLocal} from '@/lib/storage';
import {dayKey,clock,value,type Station} from '../air-quality/useStation';

export function Outings({profile,s}:{profile:ProfileStore;s:Station}){
  const p=profile.data;
  const [edit,setEdit]=useState<Outing>();
  const [error,setError]=useState('');
  const journal=useLocal<Entry[]>('exposure',[],list<Entry>);
  const today=dayKey(s.now);
  const entries:Outing[]=upcoming(p.outings,s.now);
  const summary=exposureSummary(p.outings,journal.data,s.snap?.history,s.now);
  function save(form:HTMLFormElement){
    const data=new FormData(form);
    const when=String(data.get('time'));
    const target=Date.parse(data.get('date')+'T'+when+':00+07:00');
    const repeat=data.getAll('repeat').map(Number);
    const plan={id:edit?.id,activity:String(data.get('activity')).trim(),target,time:when,duration:Number(data.get('duration')),repeat,flex:edit?.flex??true};
    const outings=saveOuting(p.outings,plan);
    if(!outings||!Number.isFinite(target)||(!repeat.length&&target<=Date.now())){setError('Kiểm tra tên, giờ tương lai và lịch bị trùng.');return}
    if(profile.save({...p,outings,saved:true})){setEdit(undefined);setError('');form.reset()}
  }
  return <section className="card tool">
    <h2><CalendarDays/> Lịch trình ngoài trời</h2>
    <form key={edit?.id??'new'} onSubmit={e=>{e.preventDefault();save(e.currentTarget)}}>
      <div className="fields">
        <label>Hoạt động<input required maxLength={80} name="activity" defaultValue={edit?.activity} placeholder="Đi bộ"/></label>
        <label>Ngày<input type="date" required min={today} name="date" defaultValue={edit?dayKey(edit.target):today}/></label>
        <label>Giờ (UTC+7)<input type="time" required name="time" defaultValue={edit?.time??'18:00'}/></label>
        <label>Số phút<input type="number" required name="duration" min={1} max={720} defaultValue={edit?.duration??40}/></label>
      </div>
      <fieldset className="chips"><legend>Lặp hằng tuần</legend>{['T2','T3','T4','T5','T6','T7','CN'].map((d,i)=><label key={d}><input type="checkbox" name="repeat" value={i} defaultChecked={edit?.repeat?.includes(i)}/>{d}</label>)}</fieldset>
      <button className="primary" disabled={!profile.ready}>{edit?'Lưu thay đổi':'Thêm hoạt động'}</button>
      {edit&&<button type="button" onClick={()=>setEdit(undefined)}>Hủy sửa</button>}
    </form>
    {(error||profile.error)&&<p role="alert">{error||profile.error}</p>}
    {entries.map(o=><div className="item" key={o.id}>
      <div><b>{o.activity}</b><p>{fullDate(o.target)} · {o.time} · {o.duration} phút {o.repeat?.length?'· Lặp hằng tuần':''}</p></div>
      {(o.target>s.now||o.repeat?.length)&&<button onClick={()=>{setEdit(o);setError('')}}>Sửa</button>}
      <button onClick={()=>{if(confirm('Xóa lịch '+o.activity+'?')&&profile.save({...p,outings:p.outings.filter(t=>t.id!==o.id)}))setEdit(undefined)}}>Xóa</button>
    </div>)}
    <h2>Nhật ký 24 giờ qua</h2>
    <p>{summary.total} phút theo lịch và nhật ký · Có số đo {summary.measured} phút · PM2.5 trung bình {value(summary.mean)} µg/m³</p>
    <form className="compose" onSubmit={e=>{
      e.preventDefault();const duration=Number(new FormData(e.currentTarget).get('minutes'));
      const end=Math.floor(Date.now()/60000)*60000;
      journal.save([...journal.data.filter(x=>x.end!==end),{start:end-duration*60000,end,duration}])
    }}><label>Số phút vừa ở ngoài trời<input name="minutes" type="number" required min="1" max="720" defaultValue="30"/></label><button className="primary" disabled={!journal.ready}>Ghi nhật ký</button></form>
    {journal.data.map(row=><div key={row.end} className="item"><span>{fullDate(row.end)} · {clock(row.start)}–{clock(row.end)} · {row.duration} phút</span><button onClick={()=>journal.save(journal.data.filter(x=>x.end!==row.end))}>Xóa</button></div>)}
    {journal.error&&<p role="alert">{journal.error}</p>}
  </section>
}
