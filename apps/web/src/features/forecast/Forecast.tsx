import {useState} from 'react';
import {ArrowUpRight,ChevronRight,ChartSpline,Sun,Moon} from 'lucide-react';
import {clock,colors,level,levels,value,dayKey,type Station,type Point} from '../air-quality/useStation';

function timeLabel(p:Point,now:number){
  return clock(p.time)+(dayKey(Date.parse(p.time))===dayKey(now)?' hôm nay':' ngày mai');
}

function Trend({rows,mode,ceiling,active,select,now}:{
  rows:Point[];mode:'band'|'pm';ceiling:number;active?:Point;select:(time?:string)=>void;now:number
}){
  const first=Date.parse(rows[0].time);
  const offset=(p:Point)=>Math.round((Date.parse(p.time)-first)/3600000);
  const count=offset(rows[rows.length-1])+1;
  const x=(p:Point)=>(offset(p)+.5)/count*100;
  const y=(p:Point)=>100-p[mode]/ceiling*100;
  // Interpolate only adjacent hours, with no overshoot at a turning point.
  const runs:Point[][]=[];
  rows.forEach((p,i)=>{
    if(!i||offset(p)-offset(rows[i-1])!==1)runs.push([]);
    runs[runs.length-1].push(p);
  });
  return <div className="plot">
    {[4,3,2,1,0].map(n=><div className="gridline" key={n} style={{bottom:n*25+'%'}}><span>{n*ceiling/4}</span></div>)}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="fill" x2="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".36"/><stop offset="1" stopColor="currentColor" stopOpacity=".01"/>
      </linearGradient></defs>
      {runs.map(run=>{
        const line=run.map((p,i)=>{
          if(!i)return 'M'+x(p)+' '+y(p);
          const prev=run[i-1],mid=(x(prev)+x(p))/2;
          return 'C'+mid+' '+y(prev)+' '+mid+' '+y(p)+' '+x(p)+' '+y(p);
        }).join(' ');
        return <g key={run[0].time}>
          <path fill="url(#fill)" d={line+' V100 H'+x(run[0])+'Z'}/>
          <path stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" fill="none" d={line}/>
        </g>;
      })}
    </svg>
    <div className="bars" onMouseLeave={()=>select()} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))select()}}>
      {rows.map(p=><button key={p.time} aria-label={timeLabel(p,now)+', AQI '+p.band+', PM2.5 '+value(p.pm)}
        style={{width:100/count+'%',left:offset(p)*100/count+'%'}}
        onMouseEnter={()=>select(p.time)} onFocus={()=>select(p.time)} onClick={()=>select(p.time)}
        onKeyDown={e=>{
          if(e.key==='ArrowRight')(e.currentTarget.nextElementSibling as HTMLElement|null)?.focus();
          if(e.key==='ArrowLeft')(e.currentTarget.previousElementSibling as HTMLElement|null)?.focus();
        }}
        className={active===p?'chosen':''}>
        <i style={{top:y(p)+'%'}}/>
        {active===p&&<b style={{top:y(p)+'%'}}>{value(p[mode])}</b>}
        {offset(p)%3===0&&<span className={offset(p)%6?'minor':''}>{clock(p.time).slice(0,2)}h</span>}
      </button>)}
    </div>
  </div>;
}
export function Forecast({station:s,full,open}:{station:Station;full:boolean;open:()=>void}){
  const [mode,setMode]=useState<'band'|'pm'>('band');
  const [selected,setSelected]=useState<string>();
  const rows=s.forecast;
  const active=rows.find(p=>p.time===selected);
  const best=rows.reduce<Point|undefined>((a,p)=>!a||p.pm<a.pm?p:a,undefined);
  const max=Math.max(mode==='band'?100:25,...rows.map(p=>p[mode]));
  const step=Math.ceil(max/20)*5;
  return <section className="card forecast">
    <div className="card-title"><h2><ChartSpline/> Dự báo 24 giờ</h2>
      <div className="switch">{(['band','pm'] as const).map(k=><button key={k} aria-pressed={mode===k} onClick={()=>setMode(k)}>{k==='band'?'AQI':'PM2.5'}</button>)}</div>
    </div>
    {!rows.length?<p className="empty">{s.stale?'Dự báo đã cũ. Đang chờ bản cập nhật mới.':s.busy?'Đang tải dự báo…':'Chưa có dự báo hợp lệ.'}</p>:<>
      <div className="legend" aria-live="polite">{active?<><b>{timeLabel(active,s.now)}</b> · AQI {active.band} · {value(active.pm)} µg/m³</>:mode==='band'?'AQI dự báo quy đổi từ PM2.5':'Nồng độ PM2.5 dự báo (µg/m³)'}</div>
      <Trend rows={rows} now={s.now} active={active} select={setSelected} mode={mode} ceiling={step*4}/>
      <div className="footnote">{best&&!s.alert?<span>Ít bụi nhất: <b>{timeLabel(best,s.now)}</b> · AQI {best.band}</span>:<span>Phát hành lúc {clock(rows[0].issued)}</span>}
      {!full&&<button onClick={open}>Xem chi tiết <ArrowUpRight size={16}/></button>}</div>
      {full&&<div className="hours">{rows.map(p=>{const h=Number(clock(p.time).slice(0,2));const Icon=h>=6&&h<18?Sun:Moon;
      return <button key={p.time} aria-pressed={active===p} onClick={()=>setSelected(p.time)}><Icon size={17}/><span>{timeLabel(p,s.now)}</span><span>{value(p.pm)} µg/m³</span><b><i style={{background:colors[level(p.band)]}}/>{p.band} · {levels[level(p.band)]}</b><ChevronRight size={15}/></button>})}</div>}
    </>}
  </section>
}
