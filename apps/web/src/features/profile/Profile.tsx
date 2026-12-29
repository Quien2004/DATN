import {groups} from '@domain';
import {UserRound} from 'lucide-react';
import type {ProfileStore} from '@/lib/storage';

export function Profile({profile}:{profile:ProfileStore}){
  const p=profile.data;
  return <section className="card tool">
    <h2><UserRound/> Hồ sơ cá nhân</h2>
    <p>Chỉ lưu trên trình duyệt này. Hồ sơ được dùng để điều chỉnh khuyến nghị và câu trả lời của trợ lý.</p>
    <div className="fields">
      <label>Tên hiển thị<input maxLength={60} value={p.name} onChange={e=>profile.save({...p,name:e.target.value,saved:true})}/></label>
      <label>Nhóm sức khỏe<select value={p.group} onChange={e=>profile.save({...p,group:e.target.value,sensitive:e.target.value==='sensitive',child:e.target.value==='child',saved:true})}>
        {Object.entries(groups).map(([key,names])=><option key={key} value={key}>{names[+p.en]}</option>)}
      </select></label>
    </div>
    <div className="chips">{(['large','en'] as const).map(key=><label key={key}><input type="checkbox" checked={!!p[key]} onChange={e=>profile.save({...p,[key]:e.target.checked,saved:true})}/>{key==='large'?'Chữ lớn':'Trợ lý và khuyến nghị bằng tiếng Anh'}</label>)}</div>
    {profile.error&&<p role="alert">{profile.error}</p>}
    <button onClick={()=>{
      if(!confirm('Xóa hồ sơ, lịch, nhật ký, hội thoại và hộp thư trên trình duyệt này?'))return;
      for(const k of ['profile','chat','exposure','alarm','inbox-v1'])localStorage.removeItem('@nhiptho/'+k);
      location.assign('/');
    }}>Xóa dữ liệu cá nhân trên máy</button>
  </section>
}
