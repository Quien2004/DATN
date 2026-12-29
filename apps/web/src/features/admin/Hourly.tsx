import {useEffect,useState} from 'react';
import {Download,Table2} from 'lucide-react';
import {dayKey,value} from '../air-quality/useStation';
import {adminRequest, type Source} from './request';

type Row={hour:number;minutes:number;pm25:number|null;pm10?:number|null;temp?:number|null;hum?:number|null;flagged?:number;gap:number};

export function Hourly({canExport,source}:{canExport:boolean;source:Source}){
  const today=dayKey(Date.now());
  const [query,setQuery]=useState('day='+today+'&first=0&last=23');
  const [revision,refresh]=useState(0);
  const [rows,setRows]=useState<Row[]>();
  const [error,fail]=useState('');
  const [saving,setSaving]=useState(false);
  const full=source==='postgres';
  const busy=!!query&&!rows&&!error;
  useEffect(()=>{
    if(!query)return;
    const ctrl=new AbortController();
    adminRequest('hourly?'+query,undefined,ctrl.signal)
      .then(r=>r.json()).then(data=>{if(!ctrl.signal.aborted)setRows(data)})
      .catch(e=>{if(!ctrl.signal.aborted)fail(e.message)});
    return ()=>ctrl.abort();
  },[query,revision]);

  async function download(){
    fail('');setSaving(true);
    try{
      const r=await adminRequest('hourly?'+query+'&download=true');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await r.blob());
      link.download='node01-'+new URLSearchParams(query).get('day')+'.csv';
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    }catch(e){fail((e as Error).message)}finally{setSaving(false)}
  }

  return <section className="card tool" id="hourly">
    <div className="card-title"><h2><Table2/> Dữ liệu theo giờ</h2>
      <span className="source">{full?'PostgreSQL · chỉ đọc':source==='station'?'API trạm · PM2.5':'Chưa có nguồn'}</span>
    </div>
    {!full&&<p>{source==='station'?'Tổng hợp từ các phút có PM2.5 hợp lệ. Kết nối PostgreSQL để xem thêm PM10, nhiệt độ, độ ẩm và cờ QC.':'Cần cấu hình API trạm hoặc PostgreSQL.'}</p>}
    <form onChange={()=>{setQuery('');setRows(undefined);fail('')}} onSubmit={e=>{
      e.preventDefault();
      const q=new URLSearchParams();
      new FormData(e.currentTarget).forEach((v,k)=>q.set(k,String(v)));
      if(Number(q.get('first'))>Number(q.get('last'))){fail('Giờ bắt đầu phải trước hoặc bằng giờ kết thúc.');return}
      fail('');setRows(undefined);setQuery(q.toString());refresh(r=>r+1);
    }}>
      <fieldset disabled={saving} className="range">
        <label>Ngày (UTC+7)<input required name="day" type="date" max={today} defaultValue={today}/></label>
        <label>Từ giờ<input required name="first" type="number" min="0" max="23" defaultValue="0"/></label>
        <label>Đến giờ<input required name="last" type="number" min="0" max="23" defaultValue="23"/></label>
        <label className="complete"><input type="checkbox" name="complete" value="true"/> Ít nhất 45 phút đo</label>
        <button className="primary" disabled={busy||source==='none'}>Xem dữ liệu</button>
      </fieldset>
    </form>
    {busy&&<p role="status">Đang tải dữ liệu giờ…</p>}
    {error&&<p role="alert">{error}</p>}
    {rows&&rows.length>0?<><div className="card-title">
      <p>{rows.length} khung giờ · {rows.reduce((n,r)=>n+r.minutes,0)} phút đo</p>
      {canExport&&<button disabled={saving} onClick={download}><Download size={17}/> {saving?'Đang tải…':'Tải CSV theo bộ lọc'}</button>}
    </div>
    <div className="scroll"><table className={full?'':'station-hours'}><thead><tr>
      <th>Giờ</th><th>Phút đo</th><th>PM2.5 TB (µg/m³)</th>
      {full&&<><th>PM10 (µg/m³)</th><th>°C</th><th>% RH</th><th>Phút có cờ QC</th></>}
      <th>Gián đoạn dài nhất (phút)</th>
    </tr></thead><tbody>
      {rows.map(r=><tr key={r.hour}><td>{String(r.hour).padStart(2,'0')}:00</td>
        <td>{r.minutes}</td><td>{value(r.pm25)}</td>
        {full&&<><td>{value(r.pm10)}</td><td>{value(r.temp)}</td><td>{value(r.hum)}</td><td>{value(r.flagged)}</td></>}
        <td className={r.gap>5?'long-gap':''}>{r.gap}</td></tr>)}
    </tbody></table></div></>:rows&&<p>Không có dữ liệu phù hợp. Thử ngày khác hoặc bỏ điều kiện 45 phút.</p>}
  </section>;
}
