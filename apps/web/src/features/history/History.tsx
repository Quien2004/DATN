import {useEffect,useState} from 'react';
import {History as Clock} from 'lucide-react';
import {base,clock,dayKey,value} from '../air-quality/useStation';

type Data={day:string;history:[number,number][];chart:[number,number,number|null,number|null][]};
export function History({now}:{now:number}){
  const [day,setDay]=useState('');
  const [data,setData]=useState<Data>();
  const [error,setError]=useState(false);
  const [attempt,retry]=useState(0);
  const today=dayKey(now);
  const query=day||today;
  useEffect(()=>{
    if(!now)return;
    const ctrl=new AbortController();setError(false);setData(undefined);
    fetch(base+'history?day='+query,{signal:ctrl.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)throw Error();
      const body=await r.json();
      if(body.day!==query)throw Error();
      if(!ctrl.signal.aborted)setData(body)
    }).catch(()=>{if(!ctrl.signal.aborted)setError(true)});
    return ()=>ctrl.abort();
  },[query,attempt,!!now]);
  const samples=data?.history??[];
  const peak=Math.max(0,...samples.map(r=>r[1])); const max=Math.max(1,peak);
  const start=Date.parse(query+'T00:00:00+07:00');
  return <section className="card">
    <div className="card-title"><h2><Clock/> Lịch sử</h2><input type="date" aria-label="Ngày đo" value={query} max={today} onChange={e=>setDay(e.target.value)}/></div>
    {error?<div className="notice">Không tải được lịch sử. <button onClick={()=>retry(attempt+1)}>Thử lại</button></div>:!data?<p className="empty">Đang tải lịch sử…</p>:!samples.length?<p className="empty">Không có mẫu đo trong ngày này.</p>:<>
      <p className="legend">PM2.5 (µg/m³) · {samples.length} mẫu phút · Cao nhất {value(peak)} µg/m³</p>
      <svg viewBox="0 0 1440 200" preserveAspectRatio="none" className="history" role="img" aria-label="PM2.5 từng phút, khoảng trống là phút không có dữ liệu">
        <path fill="none" stroke="currentColor" strokeWidth="2.5" d={samples.map(([t,v],i)=>(!i||t-samples[i-1][0]>60000?'M':'L')+((t-start)/60000)+' '+(195-190*v/max)).join(' ')}/>
      </svg>
      <div className="axis">{[0,4,8,12,16,20,24].map(h=><span key={h}>{h}h</span>)}</div>
      <table><thead><tr><th>Giờ đo</th><th>PM2.5 (µg/m³)</th><th>AQI ước tính</th><th>Dự báo +1h</th></tr></thead>
      <tbody>{data.chart.map(([t,pm,aqi,pred])=><tr key={t}><td>{clock(t)}</td><td>{value(pm)}</td><td>{value(aqi)}</td><td>{value(pred)}</td></tr>)}</tbody></table>
    </>}
  </section>
}
