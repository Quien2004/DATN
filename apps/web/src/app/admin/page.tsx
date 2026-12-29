'use client';

import {useEffect,useState} from 'react';
import {ChartNoAxesCombined,FlaskConical,ShieldCheck} from 'lucide-react';
import {value} from '@/features/air-quality/useStation';
import {Evaluation} from '@/features/admin/Evaluation';
import {Hourly} from '@/features/admin/Hourly';
import {adminRequest,type Capabilities,type User,type Session} from '@/features/admin/request';
import {Theme} from '@/components/layout/Theme';
import './admin.css';

type Metric={model:string;horizon_hours:string;mae:string;rmse:string;r2:string;high_pm25_n:string};
type Sim={horizon:number;pm:number;aqi:number};
const fields=[['pm25','PM2.5 (µg/m³)',10,0,999],['pm10','PM10 (µg/m³)',15,0,999],['temp','Nhiệt độ (°C)',27,-10,60],['hum','Độ ẩm (%)',65,0,100],['wind','Gió (km/h)',5,0,300]] as const;

function Metrics(){
  const [metrics,setMetrics]=useState<Metric[]>();
  const [error,fail]=useState('');
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const ctrl=new AbortController();
    adminRequest('metrics',undefined,ctrl.signal).then(r=>r.json())
      .then(data=>{if(!ctrl.signal.aborted)setMetrics(data)})
      .catch(e=>{if(!ctrl.signal.aborted)fail(e.message)});
    return ()=>ctrl.abort();
  },[attempt]);
  return <section className="card tool" id="metrics">
    <h2><ChartNoAxesCombined/> Đánh giá mô hình</h2>
    {error?<div role="alert">{error} <button onClick={()=>{fail('');retry(n=>n+1)}}>Thử lại báo cáo</button></div>:
      !metrics?<p>Đang đọc báo cáo…</p>:!metrics.length?<p>Báo cáo chưa có kết quả.</p>:<>
      <p>Tập kiểm tra dữ liệu ngoài · reports/metrics.csv · MAE và RMSE tính bằng µg/m³. Số mẫu bụi cao không phải tổng số quan sát.</p>
      <div className="scroll"><table><thead><tr>{['Mô hình','Mốc','MAE','RMSE','R²','Mẫu PM2.5 ≥35'].map(k=><th key={k}>{k}</th>)}</tr></thead>
      <tbody>{metrics.map(m=><tr key={m.model+m.horizon_hours}><td>{m.model}</td><td>+{m.horizon_hours}h</td>{[m.mae,m.rmse,m.r2].map((v,i)=><td key={i}>{v?Number(v).toFixed(3):'—'}</td>)}<td>{m.high_pm25_n}</td></tr>)}</tbody></table></div>
    </>}
  </section>;
}

function Simulation({horizons}:{horizons:number[]}){
  const [results,setResults]=useState<Sim[]>([]);
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  async function simulate(form:HTMLFormElement){
    const body=Object.fromEntries(new FormData(form));
    wait(true);fail('');setResults([]);
    try{setResults(await (await adminRequest('simulate',body)).json())}
    catch(e){fail((e as Error).message)}finally{wait(false)}
  }
  return <section className="card tool" id="simulate">
    <h2><FlaskConical/> Mô phỏng XGBoost</h2>
    {!horizons.length?<p>Chưa có mô hình hoặc thư viện XGBoost trên máy chủ này. Bạn vẫn có thể xem dự báo của trạm và báo cáo đánh giá.</p>:<>
      <p>Thử đầu vào giả định cho các mốc {horizons.join(', ')} giờ. Không ghi vào dự báo chính thức.</p>
      <form onChange={()=>{setResults([]);fail('')}} onSubmit={e=>{e.preventDefault();void simulate(e.currentTarget)}}>
        <fieldset disabled={busy} className="fields">{fields.map(([k,name,n,min,max])=><label key={k}>{name}<input required name={k} type="number" step="0.1" min={min} max={max} defaultValue={n}/></label>)}</fieldset>
        <button className="primary" disabled={busy}>{busy?'Đang mô phỏng…':'Chạy mô phỏng'}</button>
      </form>
      {error&&<p role="alert">{error}</p>}
      {results.map(r=><p key={r.horizon}>+{r.horizon}h · {value(r.pm)} µg/m³ · AQI {r.aqi}</p>)}
    </>}
  </section>;
}

export default function Admin(){
  const [session,setSession]=useState<{user:User;access:Capabilities}>();
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    let timer:number|undefined;
    async function restore(){
      try{
        const {user}:Session=await (await adminRequest('auth/session',undefined,ctrl.signal)).json();
        if(ctrl.signal.aborted)return;
        if(!user){location.replace('/admin/login');return}
        const access=await (await adminRequest('capabilities',undefined,ctrl.signal)).json();
        if(ctrl.signal.aborted)return;
        setSession({user,access});
        window.clearTimeout(timer);
        timer=window.setTimeout(()=>location.replace('/admin/login'),Math.max(1000,user.expires*1000-Date.now()));
      }catch(e){
        if(!ctrl.signal.aborted){setSession(undefined);fail((e as Error).message)}
      }
    }
    function resume(e:PageTransitionEvent){if(e.persisted)location.reload()}
    function visible(){if(!document.hidden)void restore()}
    void restore();
    window.addEventListener('pageshow',resume);
    document.addEventListener('visibilitychange',visible);
    return ()=>{
      ctrl.abort();window.clearTimeout(timer);
      window.removeEventListener('pageshow',resume);
      document.removeEventListener('visibilitychange',visible);
    };
  },[]);
  async function logout(){
    wait(true);fail('');
    try{
      await adminRequest('auth/logout',{});
      setSession(undefined);location.replace('/admin/login');
    }catch{fail('Chưa đăng xuất được. Kiểm tra kết nối và thử lại.');wait(false)}
  }
  const admin=session?.user.role==='admin';
  return <main className="wrap admin">
    <div className="location"><h1><ShieldCheck/> Nhịp Thở · Quản trị</h1>
      <div className="actions"><a href="/">Về tổng quan</a>
        {session&&<button className="logout" disabled={busy} onClick={logout}>Đăng xuất</button>}<Theme/>
      </div>
    </div>
    {error&&<div role="alert" className="notice">{error} <button onClick={()=>location.reload()}>Thử lại</button></div>}
    {!session&&!error&&<p role="status">Đang kiểm tra phiên đăng nhập…</p>}
    {session&&<>
      <div className="admin-links" role="navigation" aria-label="Mục quản trị">
        <strong>{session.user.login} · {admin?'Quản trị viên':'Chỉ xem'}</strong>
        <a href="#hourly">Số đo</a><a href="#evaluation">Đối chiếu</a><a href="#metrics">Báo cáo</a>
        {admin&&<a href="#simulate">Mô phỏng</a>}
      </div>
      <Hourly canExport={admin} source={session.access.source}/>
      <Evaluation/>
      <Metrics/>
      {admin&&<Simulation horizons={session.access.simulation}/>}
    </>}
  </main>;
}
