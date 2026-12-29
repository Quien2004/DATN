import {MessageCircle,CalendarDays,Bell,UserRound,LayoutGrid,ChartSpline,History,Wind,RefreshCw,MapPin} from 'lucide-react';
import {clock,type Station} from '@/features/air-quality/useStation';
import {Theme} from './Theme';

const sections=[['Tổng quan',LayoutGrid],['Dự báo',ChartSpline],['Lịch sử',History],['Trợ lý',MessageCircle],['Lịch trình',CalendarDays]] as const;

export function AppShell({station:s,tab,select,unread,children}:{unread:number;station:Station;tab:number;select:(n:number)=>void;children:React.ReactNode}){
  return <>
    <header><div className="wrap top">
      <button className="brand" onClick={()=>select(0)}><Wind size={36} strokeWidth={2.6}/>Nhịp Thở</button>
      <nav aria-label="Điều hướng">{sections.map(([label,Icon],i)=>
        <button key={label} onClick={()=>select(i)} aria-current={tab===i?'page':undefined}><Icon size={18}/>{label}</button>)}</nav>
      <div className="actions">
        <Theme/>
        <button aria-label="Hộp thư" aria-current={tab===6?'page':undefined} onClick={()=>select(6)}><Bell size={20}/>{unread>0&&<sup>{unread}</sup>}</button>
        <button aria-label="Hồ sơ" aria-current={tab===5?'page':undefined} onClick={()=>select(5)}><UserRound size={20}/></button>
      </div>
    </div></header>
    <main className="wrap station">
      <div className="location">
        <h1><MapPin size={23}/>Thanh Khê, Đà Nẵng</h1>
        <div className="update">
          <span className="network"><b className={s.latest?'online':''}/>{s.latest?'Trạm trực tuyến':s.busy?'Đang kết nối':'Chờ tín hiệu'}</span>
          <span>{s.latest?'Cập nhật lúc '+clock(s.latest.time):'Trạm node01'}</span>
          <button title="Làm mới" aria-label="Làm mới" disabled={s.busy} onClick={s.refresh}><RefreshCw size={16} className={s.busy?'animate-spin':''}/></button>
        </div>
      </div>
      {s.alert&&<div role="alert" className="notice"><strong>{s.alert}</strong> · Trạm phát hiện nhiều mẫu bụi bất thường liên tiếp.</div>}
      {s.dust?.status==="unavailable"&&!s.error&&<div className="notice" role="status">Chưa đủ số đo để cảnh báo bụi tức thời.</div>}
      {s.error&&<div className="notice" role="status">Mất kết nối với nguồn dự báo. <button onClick={s.refresh}>Thử lại</button></div>}
      <div className={tab===0?'dashboard':'panel-view'}>{children}</div>
      <footer>Trạm node01 · Giờ Việt Nam (UTC+7) <span>Số liệu cảm biến mang tính tham khảo.</span></footer>
    </main>
  </>;
}
