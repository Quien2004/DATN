import {useEffect,useState} from 'react';
import {loadProfile} from '@domain';

export type Outing={id:number;activity:string;target:number;time:string;duration:number;repeat?:number[];flex:boolean};
export type Profile={name:string;group:string;en:boolean;large:boolean;saved:boolean;outings:Outing[];sensitive?:boolean;child?:boolean};
export type Message={text:string;user?:boolean;at:number;details?:string;chips?:string[]};
export type Notice={id:string;at:number;title?:string;body?:string;read?:boolean;deleted?:boolean};
export type Entry={start:number;end:number;duration:number};
const prefix='@nhiptho/';
export function useLocal<T>(key:string,initial:T,parse:(v:unknown)=>T){
  const [data,set]=useState(initial);
  const [error,fail]=useState('');
  const [ready,enable]=useState(false);
  useEffect(()=>{
    function read(){
      try{
        const raw=localStorage.getItem(prefix+key);
        set(raw===null?initial:parse(JSON.parse(raw)));enable(true);fail('');
      }catch{enable(false);fail('Không đọc được dữ liệu cũ. Bản gốc chưa bị ghi đè.')}
    }
    function sync(e:StorageEvent){if(e.key===prefix+key||e.key===null)read()}
    read();window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[key]);
  function save(next:T){
    if(!ready)return false;
    try{
      localStorage.setItem(prefix+key,JSON.stringify(next));set(next);fail('');return true;
    }catch{fail('Không lưu được. Kiểm tra dung lượng trình duyệt.');return false}
  }
  return {data,save,error,ready};
}
export function list<T>(raw:unknown):T[]{
  if(!Array.isArray(raw)||raw.some(item=>!item||typeof item!=='object'))throw Error();
  return raw;
}
export function useProfile(){
  const profile=useLocal<Profile>('profile',loadProfile(),raw=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error();
    const p=loadProfile(raw);
    if('outings' in raw&&list(raw.outings).length!==p.outings.length)throw Error();
    return p;
  });
  useEffect(()=>{
    document.documentElement.classList.toggle('large',!!profile.data.large);
  },[profile.data.large]);
  return profile;
}
export type ProfileStore=ReturnType<typeof useProfile>;
