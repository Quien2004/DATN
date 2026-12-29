import {useEffect,useRef,useState} from 'react';
import {MessageCircle,Send} from 'lucide-react';
import {reply,resetContext} from '@domain';
import {type Message,type Profile,list,useLocal} from '@/lib/storage';
import type {Station} from '../air-quality/useStation';

export function Assistant({s,p}:{s:Station;p:Profile}){
  const chat=useLocal<Message[]>('chat',[],list<Message>);
  const [text,set]=useState('');
  const ctx=useRef(resetContext(p));
  const panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{ctx.current=resetContext(p)},[p]);
  useEffect(()=>{const el=panel.current;if(el)el.scrollTop=el.scrollHeight},[chat.data]);
  const en=p.en;
  const last=chat.data.at(-1);
  const suggestions=last?.chips?.length?last.chips:en?['Air quality now?','Forecast','Running at 18:00?']:['Không khí bây giờ?','Dự báo sắp tới','18:00 chạy bộ 40 phút?'];
  function ask(input:string){
    const q=input.trim();if(!q)return;
    const data={...(!s.error?s.snap:{}),latest:s.latest??null,forecasts:s.forecast};
    const at=Date.now();
    const answer=reply(q,data,ctx.current,at,{reminders:false,dustAlert:!!s.alert});
    const result=answer.kind==='remind'?(en?'Reminders require the phone app.':'Hãy mở ứng dụng trên điện thoại để đặt lời nhắc.'):answer.text;
    if(chat.save([...chat.data,{text:q,user:true,at},{text:result,at,chips:answer.chips}])){
      ctx.current={...answer.context,lastAnswer:result};set('');
    }
  }
  return <section className="card tool">
    <div className="card-title"><h2><MessageCircle/>{en?'Air quality assistant':'Hỏi trợ lý'}</h2>
      <button disabled={!chat.data.length} onClick={()=>{if(confirm(en?'Clear conversation?':'Xóa cuộc trò chuyện?')&&chat.save([]))ctx.current=resetContext(p)}}>{en?'Clear':'Xóa hội thoại'}</button></div>
    <div ref={panel} className="conversation" role="log">
      {!chat.data.length&&<p>{en?'Ask about current readings or a time to go outside.':'Bạn muốn xem số đo hiện tại hay tìm thời điểm ra ngoài?'}</p>}
      {chat.data.map((m,i)=><div key={i} className={m.user?'mine':'answer'}>{m.text}{m.details&&<details><summary>{en?'More':'Chi tiết'}</summary>{m.details}</details>}</div>)}
    </div>
    <div className="chips">{suggestions.map((q,i)=><button disabled={!chat.ready} key={i} onClick={()=>ask(q)}>{q}</button>)}</div>
    <form className="compose" onSubmit={e=>{e.preventDefault();ask(text)}}>
      <input maxLength={800} aria-label="Câu hỏi" placeholder={en?'Your question…':'Nhập câu hỏi…'} value={text} onChange={e=>set(e.target.value)}/>
      <button className="primary" aria-label="Gửi" disabled={!text.trim()||!chat.ready}><Send size={19}/></button></form>
    {chat.error&&<p role="alert">{chat.error}</p>}
  </section>
}
