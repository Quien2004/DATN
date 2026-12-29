import {useCallback, useEffect, useRef, useState} from 'react';

export type Sample = {time:string;pm25:number|null;pm10:number|null;temp:number|null;hum:number|null;aqi:number|null};
export type Point = {shap?:{base:number;effects:Record<string,number>};issued:string;origin:string;time:string;pm:number;band:number;horizon:number};
export type Snapshot = {latest:Sample|null;hourly:{time:string;aqi:number|null}|null; forecasts:Point[];history:[number,number][]};
type Dust = {latest:Sample|null;status:'normal'|'alert'|'unavailable';time?:string;spike?:boolean};
export const base='/api/v1/stations/node01/';
export const clock=(time:string|number)=>new Date(time).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Ho_Chi_Minh'});
export const dayKey=(time:number)=>new Date(time+7*3600000).toISOString().slice(0,10);
export const value=(n?:number|null)=>n==null?'—':n.toLocaleString('vi-VN',{maximumFractionDigits:1});
export const levels=['Tốt','Trung bình','Kém','Xấu','Rất xấu','Nguy hại'];
export const colors=['#45d594','#ffda58','#ff934b','#f04c5f','#a254bf','#872342'];
export function level(n:number){return [50,100,150,200,300,Infinity].findIndex(v=>n<=v)}

export function useStation(){
  const [snap,setSnap]=useState<Snapshot>();
  const [dust,setDust]=useState<Dust>();
  const [now,setNow]=useState(0);
  const [error,setError]=useState(false);
  const [busy,setBusy]=useState(true);
  const pending=useRef(new Map<string,AbortController>());
  const load=useCallback(async(kind:'snapshot'|'dust')=>{
    if(document.hidden||pending.current.has(kind))return;
    const ctrl=new AbortController();
    pending.current.set(kind,ctrl);
    if(kind==='snapshot')setBusy(true);
    const timer=setTimeout(()=>ctrl.abort(),kind==='dust'?8500:14000);
    try {
      const r=await fetch(base+kind,{cache:'no-store',signal:ctrl.signal});
      if(!r.ok)throw Error();
      const data=await r.json();
      if(pending.current.get(kind)!==ctrl)return;
      if(kind==='dust')setDust(data);
      else {
        if(!Array.isArray(data.forecasts))throw Error();
        setSnap(data); setError(false);
      }
    } catch {
      if(pending.current.get(kind)!==ctrl)return;
      if(kind==='dust')setDust({status:'unavailable',latest:null});
      else setError(true);
    } finally {
      clearTimeout(timer);
      if(pending.current.get(kind)===ctrl){
        pending.current.delete(kind);setNow(Date.now());
        if(kind==='snapshot')setBusy(false);
      }
    }
  },[]);
  const refresh=useCallback(()=>{void load('dust');void load('snapshot')},[load]);
  useEffect(()=>{
    const active=pending.current;
    function cancel(){active.forEach(c=>c.abort());active.clear()}
    function visible(){cancel();setNow(Date.now());if(!document.hidden)refresh()}
    visible();
    const fast=setInterval(()=>{if(!document.hidden){setNow(Date.now());void load('dust')}},10000);
    const slow=setInterval(()=>void load('snapshot'),60000);
    document.addEventListener('visibilitychange',visible);
    return ()=>{cancel();clearInterval(fast);clearInterval(slow);document.removeEventListener('visibilitychange',visible)};
  },[load,refresh]);
  const latest=[dust?.latest,error?null:snap?.latest].filter((s):s is Sample=>!!s&&now-Date.parse(s.time)<=120000&&now-Date.parse(s.time)>=-5000)
    .sort((a,b)=>Date.parse(b.time)-Date.parse(a.time))[0];
  const alert=dust?.status==='alert'&&dust.time&&now-Date.parse(dust.time)<45000?(dust.spike?'Bụi tăng nhanh':'Bụi cao'):null;
  const rows=snap?.forecasts??[];
  const stale=!!rows.length&&now-Date.parse(rows[0].issued)>7200000;
  const forecast=error||stale?[]:rows.filter(p=>Date.parse(p.time)>now);
  return {latest,alert,now,snap,error,busy,refresh,forecast,stale,dust};
}
export type Station=ReturnType<typeof useStation>;
