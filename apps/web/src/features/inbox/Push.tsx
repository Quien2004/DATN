import {useEffect,useState} from 'react';

async function request(path:string,body?:unknown){
  const r=await fetch('/station/push/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  if(!r.ok)throw Error();
  return r.json();
}
export function Push(){
  const [enabled,set]=useState(false);
  const [ready,init]=useState(false);
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  useEffect(()=>{
    if(!('serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window)){
      fail('Trình duyệt này chưa hỗ trợ Web Push.');return;
    }
    navigator.serviceWorker.ready
      .then(r=>r.pushManager.getSubscription()).then(sub=>{set(!!sub);init(true)})
      .catch(()=>fail('Không thể kết nối dịch vụ thông báo.'));
  },[]);
  async function toggle(){
    wait(true);fail('');
    try{
      if(!enabled&&await Notification.requestPermission()!=='granted'){
        fail('Trình duyệt chưa cấp quyền thông báo.');return;
      }
      const reg=await navigator.serviceWorker.ready;
      const existing=await reg.pushManager.getSubscription();
      if(enabled){
        if(existing){await request('remove',{endpoint:existing.endpoint});await existing.unsubscribe()}
        set(false);
      }else{
        const {key}=await request('key');
        const sub=existing??await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(key)});
        try{await request('subscribe',sub.toJSON())}
        catch(err){if(!existing)await sub.unsubscribe();throw err}
        set(true);
      }
    }catch{fail('Không cập nhật được đăng ký. Kiểm tra quyền và dịch vụ Web Push của trạm.')}
    finally{wait(false)}
  }
  return <div><p>Nhận cảnh báo bụi khi đóng trang. Khi bật, máy chủ lưu đăng ký thông báo của trình duyệt.</p>
    <button className="primary" disabled={!ready||busy} onClick={toggle}>{enabled?'Tắt thông báo':'Bật thông báo'}</button>
    {error&&<p role="status">{error}</p>}</div>
}
