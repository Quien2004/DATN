import {useEffect,useState} from 'react';
import {Activity} from 'lucide-react';
import {base,clock,dayKey,value,useStation} from '../air-quality/useStation';

export function Evaluation(){
  const s=useStation();
  const [rows,set]=useState<[number,number,number|null,number|null][]>([]);
  const [loading,wait]=useState(true);
  const [attempt,retry]=useState(0);
  const [error,fail]=useState(false);
  const current=dayKey(s.now);
  const issue=s.snap?.forecasts[0]?.issued;
  useEffect(()=>{
    if(!s.now)return;
    const ctrl=new AbortController();
    set([]);fail(false);wait(true);
    fetch(base+'history?day='+current,{signal:ctrl.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)throw Error();
      const data=await r.json();
      if(!Array.isArray(data.chart))throw Error();
      if(!ctrl.signal.aborted)set(data.chart);
    }).catch(()=>{if(!ctrl.signal.aborted)fail(true)})
      .finally(()=>{if(!ctrl.signal.aborted)wait(false)});
    return ()=>ctrl.abort();
  },[current,issue,attempt]);
  const matches=rows.filter(r=>r[3]!=null&&r[2]!=null);
  const mae=matches.length?matches.reduce((v,r)=>v+Math.abs(r[2]!-r[3]!),0)/matches.length:null;
  const [h,choose]=useState(1);
  const explained=s.forecast.filter(f=>f.shap);
  const point=explained.find(p=>p.horizon===h)??explained[0];
  return <section className="card tool" id="evaluation">
    <h2><Activity/> Thực đo và dự báo +1h</h2>
    {error?<p role="alert">Không đọc được lịch sử. <button onClick={()=>retry(n=>n+1)}>Thử lại</button></p>:
      loading?<p>Đang đối chiếu…</p>:!rows.length?<p>Chưa có số đo hôm nay.</p>:<>
      <p>Hôm nay ({current}) · {matches.length} cặp cùng phút · MAE {value(mae)} điểm AQI (quy đổi từ PM2.5)</p>
      <div className="scroll"><table><thead><tr><th>Thời điểm</th><th>PM2.5 đo (µg/m³)</th><th>AQI ước tính</th><th>AQI dự báo</th></tr></thead>
        <tbody>{rows.map(([t,pm,a,b])=><tr key={t}><td>{clock(t)}</td><td>{value(pm)}</td><td>{value(a)}</td><td>{value(b)}</td></tr>)}</tbody></table></div>
    </>}
    <h2>Giải thích dự báo · SHAP</h2>
    {point&&<select aria-label="Mốc SHAP" value={point.horizon} onChange={e=>choose(Number(e.target.value))}>{explained.map(f=><option key={f.horizon} value={f.horizon}>+{f.horizon}h · {clock(f.time)}</option>)}</select>}
    {point?.shap?<><p>Giá trị nền {value(point.shap.base)} → dự báo {value(point.pm)} µg/m³</p>
      {Object.entries(point.shap.effects).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).map(([k,n])=><div className="item" key={k}><b>{k}</b>{value(n)} µg/m³</div>)}</>:<p>{s.busy?'Đang kiểm tra dữ liệu giải thích…':'Chưa có dữ liệu SHAP khớp với bản dự báo hiện tại.'}</p>}
  </section>
}
