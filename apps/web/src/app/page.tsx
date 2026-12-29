'use client';
import {useEffect,useState} from 'react';
import {AppShell} from '@/components/layout/AppShell';
import {useStation} from '@/features/air-quality/useStation';
import {Overview} from '@/features/air-quality/Overview';
import {Forecast} from '@/features/forecast/Forecast';
import {History} from '@/features/history/History';
import {Assistant} from '@/features/assistant/Assistant';
import {Outings} from '@/features/outings/Outings';
import {Profile} from '@/features/profile/Profile';
import {Inbox,useInbox} from '@/features/inbox/Inbox';
import {useProfile} from '@/lib/storage';

const paths=['','forecast','history','assistant','outings','profile','inbox'];
export default function Page(){
  const station=useStation();
  const profile=useProfile();
  const inbox=useInbox(station);
  const [tab,setTab]=useState(0);
  useEffect(()=>{
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(()=>undefined);
    function sync(){setTab(Math.max(0,paths.indexOf(location.hash.slice(1))))}
    sync();window.addEventListener('hashchange',sync);
    return ()=>window.removeEventListener('hashchange',sync);
  },[]);
  function select(i:number){location.hash=paths[i];setTab(i);window.scrollTo(0,0)}
  const unread=inbox.data.filter(n=>!n.read&&!n.deleted&&n.at<=station.now).length;
  return <AppShell station={station} tab={tab} select={select} unread={unread}>
    {tab===0&&<Overview station={station} profile={profile.data}/>}
    {tab<=1&&<Forecast station={station} full={tab===1} open={()=>select(1)}/>}
    {tab===2&&<History now={station.now}/>}
    {tab===3&&<Assistant s={station} p={profile.data}/>}
    {tab===4&&<Outings profile={profile} s={station}/>}
    {tab===5&&<Profile profile={profile}/>}
    {tab===6&&<Inbox inbox={inbox} now={station.now}/>}
  </AppShell>
}
