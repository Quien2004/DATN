'use client';

import {useEffect,useState} from 'react';
import {Wind,Eye,EyeOff,ArrowLeft,ShieldCheck} from 'lucide-react';
import {Theme} from '@/components/layout/Theme';
import {River} from '@/features/air-quality/River';
import {adminRequest,type Session} from '@/features/admin/request';
import '../admin.css';

export default function Login(){
  const [setup,setSetup]=useState<boolean>();
  const [visible,show]=useState(false);
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  useEffect(()=>{
    const ctrl=new AbortController();
    adminRequest('auth/session',undefined,ctrl.signal).then(r=>r.json()).then((s:Session)=>{
      if(ctrl.signal.aborted)return;
      if(s.user)location.replace('/admin');
      else setSetup(s.setup);
    }).catch(e=>{if(!ctrl.signal.aborted)fail(e.message)});
    return ()=>ctrl.abort();
  },[]);

  async function submit(form:HTMLFormElement){
    const fields=new FormData(form);
    const login=String(fields.get('login')).trim();
    const password=String(fields.get('password'));
    if(setup&&password!==fields.get('confirm')){fail('Hai mật khẩu chưa khớp.');return}
    if(!login){fail('Nhập tên đăng nhập hoặc email.');return}
    wait(true);fail('');
    try{
      if(setup){
        await adminRequest('auth/setup',{login,password});
        setSetup(false);
      }
      await adminRequest('auth/login',{login,password,code:String(fields.get('code')??'').trim()});
      location.replace('/admin');
    }catch(e){fail((e as Error).message);wait(false)}
  }
  return <main className="wrap admin sign-in">
    <div className="location">
      <a href="/"><ArrowLeft size={18}/> Về tổng quan</a>
      <div className="actions"><Theme/></div>
    </div>
    <div className="entry card">
      <div className="entry-scene"><River phase="night" hazy={false}/>
        <strong><Wind size={32}/> Nhịp Thở</strong>
        <span>Trạm Thanh Khê, Đà Nẵng</span>
      </div>
      <form method="post" className="tool" onSubmit={e=>{e.preventDefault();void submit(e.currentTarget)}}>
        {setup===undefined?(!error&&<p role="status">Đang kiểm tra tài khoản…</p>):<>
          <h1>{setup?'Tạo quản trị viên đầu tiên':'Đăng nhập quản trị'}</h1>
          <p>{setup?'Đặt thông tin đăng nhập cho máy này. Sau khi tạo, trang sẽ tự đóng đăng ký.':'Dùng tài khoản được cấp cho trạm. Nếu đã bật xác thực hai lớp, nhập thêm mã 6 số.'}</p>
          <label>Tên đăng nhập hoặc email
            <input required name="login" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={160}/>
          </label>
          <div className="password-field">
            <label htmlFor="password">Mật khẩu</label>
            <input id="password" name="password" type={visible?'text':'password'} autoComplete={setup?'new-password':'current-password'}
              required minLength={setup?12:1} maxLength={128} placeholder={setup?'Ít nhất 12 ký tự':undefined}/>
            <button type="button" aria-label={visible?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>show(!visible)}>
              {visible?<EyeOff size={19}/>:<Eye size={19}/>}
            </button>
          </div>
          {setup?<label>Nhập lại mật khẩu<input name="confirm" type="password" autoComplete="new-password" required maxLength={128}/></label>:
            <label>Mã xác thực hai lớp (nếu có)<input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}"/></label>}
        </>}
        {error&&<p role="alert">{error}</p>}
        {setup===undefined?error&&<button type="button" onClick={()=>location.reload()}>Thử lại</button>:
          <button className="primary" disabled={busy}><ShieldCheck size={19}/>{busy?'Đang xác thực…':setup?'Tạo tài khoản':'Đăng nhập'}</button>}
      </form>
    </div>
  </main>;
}
