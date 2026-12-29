export type Source='station'|'postgres'|'none';
export type Capabilities={source:Source;simulation:number[]};

export type User={login:string;role:'admin'|'viewer';expires:number};
export type Session={user:User|null;setup:boolean};

export async function adminRequest(path:string,body?:object,signal?:AbortSignal){
  const r=await fetch('/api/v1/admin/'+path,{
    method:body?'POST':'GET',
    credentials:'same-origin',headers:{'X-Nhiptho':'admin','Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,
    cache:'no-store',signal
  }).catch(()=>{throw Error('Không kết nối được API quản trị. Kiểm tra máy chủ và thử lại.')});
  if(!r.ok){
    if(r.status===401&&location.pathname==='/admin')location.replace('/admin/login');
    const reason=(await r.json().catch(()=>({}))).detail;
    throw Error(typeof reason==='string'?reason:r.status===422?'Kiểm tra lại các giá trị đã nhập.':'Không thể tải dữ liệu quản trị. Vui lòng thử lại.');
  }
  return r;
}
