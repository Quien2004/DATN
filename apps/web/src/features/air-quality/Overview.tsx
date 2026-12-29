import {Droplets,Thermometer,Wind,CloudFog,Info,Volume2,Radio} from 'lucide-react';
import {type Station,value,level,levels,colors,clock} from './useStation';
import {River} from './River';
import {rule} from '@domain';
import type {Profile} from '@/lib/storage';

const metrics=[['pm25','Bụi mịn PM2.5','µg/m³',Wind],['pm10','Bụi PM10','µg/m³',CloudFog],['temp','Nhiệt độ','°C',Thermometer],['hum','Độ ẩm','%',Droplets]] as const;
const bounds=[0,50,100,150,200,300,500];

function Dial({aqi}:{aqi?:number|null}){
  const i=aqi==null?-1:level(aqi);
  const fraction=i<0?0:Math.min(1,Math.max(0,(aqi!-bounds[i])/(bounds[i+1]-bounds[i])));
  // Equal angular sectors for the six health categories, not a linear scale.
  return <div className="dial">
    <svg viewBox="0 0 220 220" aria-hidden="true">
      {colors.map((color,k)=><circle key={color} cx="110" cy="110" r="94" fill="none"
        stroke={i<0?'#90a6c0':color} strokeWidth="10" strokeLinecap="round" pathLength="360"
        strokeDasharray="36 324" transform={'rotate('+(138+45*k)+' 110 110)'}/>)}
      {i>=0&&<g className="pointer" style={{transform:'rotate('+(138+45*i+36*fraction)+'deg)'}}>
        <circle cx="204" cy="110" r="13" fill="#122040"/>
        <circle cx="204" cy="110" r="9" stroke="white" strokeWidth="4" fill={colors[i]}/>
      </g>}
    </svg>
    <strong data-testid="aqi">{aqi??'—'}</strong>
    <span>AQI</span>
    <div className="dial-ends"><small>Tốt</small><small>Nguy hại</small></div>
  </div>;
}

export function Overview({station:s,profile}:{station:Station;profile:Profile}){
  const aqi=s.latest?.aqi;
  const idx=aqi==null?-1:level(aqi);
  const status=idx<0?(s.busy?'Đang kết nối':'Chờ dữ liệu mới'):levels[idx];
  const tip=s.alert?'Có cảnh báo bụi tại trạm. Hạn chế vận động ngoài trời.':idx>=0?rule(idx,profile):s.busy?'Đang nhận số đo từ trạm…':'Chưa có mẫu PM2.5 hợp lệ trong 2 phút gần đây.';
  const hourly=s.snap?.hourly;
  const hourOk=hourly?.aqi!=null&&!s.error&&s.now-Date.parse(hourly.time)<130*60000;
  const h=Number(clock(s.now).slice(0,2));
  const phase=h<5||h>=19?'night':h<7||h>=16?'dusk':'day';

  function speak(){
    if(!('speechSynthesis' in window))return;
    speechSynthesis.cancel();
    const text=new SpeechSynthesisUtterance('Thanh Khê, Đà Nẵng. AQI ước tính '+(aqi??'')+'. '+status+'. '+tip);
    text.lang='vi-VN';speechSynthesis.speak(text);
  }
  return <>
    <section className="hero" aria-label="Chất lượng không khí hiện tại">
      <River phase={phase} hazy={idx>=2}/>
      <Dial aqi={aqi}/>
      <div className="summary">
        <div className="eyebrow">AQI ước tính từ PM2.5 <button aria-label="Đọc chỉ số" onClick={speak}><Volume2 size={18}/></button></div>
        <h2><i style={{background:colors[idx]??'#abc0ce'}}/>{status}</h2>
        <p>{tip}</p>
        <details className="hourly"><summary><Info size={15}/><span>NowCast<span className="per-hour"> theo giờ</span></span><strong>{hourOk?hourly.aqi:'—'}</strong></summary>
          <p>{hourOk?'Giờ bắt đầu '+clock(hourly.time)+'. ':'Chưa có dữ liệu giờ mới. '}NowCast dùng nhiều giờ quan trắc, khác với chỉ số ước tính từ mẫu bụi mới nhất.</p>
        </details>
      </div>
    </section>
    <section className="card readings">
      <div className="card-title"><h2><Radio/> Số đo hiện tại</h2></div>
      <div className="metrics">{metrics.map(([key,title,unit,Icon])=>
        <article className={'metric '+key} key={key}>
          <Icon size={24}/><h3>{title}</h3>
          <div><strong>{value(s.latest?.[key])}</strong> <small>{unit}</small></div>
        </article>)}</div>
    </section>
  </>;
}
