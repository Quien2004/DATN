import {memo} from 'react';

// A stylised view from the Hàn riverbank. Fixed geometry avoids SSR randomness.
const towers = [
  [35,43],[20,31],[18,48],[27,55],[19,32],[25,38],[26,21],[31,62],[14,39],[19,35],
  [24,76],[23,57],[27,33],[16,44],[23,91],[18,61],[28,40],[22,52],[19,26],[16,24],
  [34,38],[16,33],[34,70],[20,49],[29,104],[18,61],[21,85],[31,43],[18,67],[30,57],[24,89],[34,63],
];
const skyline=towers.map(([w,h],i)=>({x:90+towers.slice(0,i).reduce((n,t)=>n+t[0]+2,0),w,h}));
const segments=Array.from({length:3},(_,i)=>165+i*155);
const dragon='M70 210 Q118 231 165 204 Q242 135 320 204 T475 204 Q552 135 630 204 Q668 230 697 164';

export const River=memo(function River({phase,hazy}:{phase:'day'|'dusk'|'night';hazy:boolean}){
  return <svg className={'river '+phase+(hazy?' hazy':'')} viewBox="0 0 800 340" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stopColor="var(--zenith)"/><stop offset=".55" stopColor="var(--middle)"/><stop offset="1" stopColor="var(--horizon)"/>
      </linearGradient>
      <radialGradient id="glow">
        <stop stopColor="var(--sun)"/><stop offset="1" stopColor="var(--sun)" stopOpacity="0"/>
      </radialGradient>
      <linearGradient id="water" x2=".16" y2="1">
        <stop stopColor="var(--water)"/><stop offset="1" stopColor="#142749"/>
      </linearGradient>
      <linearGradient id="gold" x2="0" y2="1">
        <stop stopColor="#fff49c"/><stop offset=".5" stopColor="#ffc557"/><stop offset="1" stopColor="#ff8337"/>
      </linearGradient>
      <pattern id="windows" width="9" height="14" patternUnits="userSpaceOnUse">
        <path stroke="#ffdfa0" strokeWidth="2" d="M1 2h4m0 6h3"/><path stroke="#b6faff" strokeWidth="2" d="M1 11h2"/>
      </pattern>
      <pattern id="rail" width="9" height="6" patternUnits="userSpaceOnUse">
        <path fill="none" stroke="#fff6bb" d="M0 6L4 0L9 6"/>
      </pattern>
    </defs>
    <path fill="url(#sky)" d="M0 0h800v250H0z"/>
    <circle cx="535" cy="106" r="195" fill="url(#glow)" opacity=".56"/>
    <circle cx="535" cy="106" r={phase==='night'?30:45} fill="var(--sun)"/>
    {phase==='night'&&Array.from({length:64},(_,i)=><circle key={i} cx={(i*137)%800} cy={7+i*i*53%120} r={i%3*.38+.35} fill="white" opacity=".7"/>)}
    <g fill="#f6f7ff" opacity={phase==='night'?.1:.34}>
      <path d="M236 79q51-8 68-17t47-5q28-24 62-10q13 6 35 4l-39 9q-63 1-83 12zM339 83l94-14-39 10z"/>
      <path d="M567 57q43-6 73-21q24-11 57-4q31-19 103-10v17l-100 2zM590 63l142-16-84 14zM416 111l131-12-46 9z"/>
    </g>
    <path d="M0 100L110 86l60 34 83-8 38-16 63 23 60-6 62 29 34-6 57-19 44-6 35-20 46-4 34-19 25 4 49-26v198H0Z" fill="var(--far)"/>
    <path d="M0 99l168 7 123 53 37-7 40-15 25 6 39-6 49 20 52 3 52-17 21 1 76-34 28 4 90-28v165H0Z" fill="var(--near)"/>
    <g fill="var(--city)">
      {skyline.map(({x,w,h},i)=><g transform={'translate('+x+','+(239-h)+')'} key={x}>
        <path d={'M0 0h'+w+'v'+h+'H0z'}/>
        <rect x={w*.7} width={w*.3} height={h} fill="#13254b" opacity=".46"/>
        <rect x="3" y="4" width={w*.65} height={h-5} fill="url(#windows)" opacity={i%2?.59:.32}/>
        {i%3===0&&<path d={'M3 0v-5h'+(w-8)+'v5'}/>}
        {h>72&&<path d={'M5 0v-8h9v-14m-14 23h'+w} stroke="#fee3a3" strokeWidth="1.5"/>}
      </g>)}
    </g>
    <path fill="#13274a" d="M0 226l204-1 162 10 266-9 168 2v19H0z"/>
    <path fill="url(#water)" d="M0 242h800v98H0z"/>
    {Array.from({length:125},(_,i)=><path key={i} stroke={['#7ac9fd','#9ac7fa','#ffe0a1','#f4ad96'][i%4]} opacity=".33"
      d={'M'+(i*211%800)+' '+(245+i*i*13%94)+'h'+(i%11+1)*3}/>)}
    {[220,318,420,540,634,710,765].map(x=><g key={x} stroke="#ffcb77">
      {Array.from({length:19},(_,i)=><path key={i} strokeWidth={i%3+1} opacity={.9-i*.04} d={'M'+(x-12+(i*x)%19)+' '+(244+i*4)+'h'+(7+i*7%22)}/>)}
    </g>)}
    <g fill="#132344" stroke="#203a63">
      {[87,165,320,475,630,755].map(x=><path key={x} transform={'translate('+x+' 211)'} d="M-26 0H26L10 16V39H-10V16Z"/>)}
    </g>
    <path stroke="#192343" strokeWidth="11" d="M0 212H800"/>
    <path stroke="#ffbf58" strokeWidth="3" d="M0 207H800M0 216H800"/>
    <path fill="url(#rail)" d="M0 201h800v6H0z"/>
    <path stroke="#ffe993" d="M0 201H800"/>
    {segments.map((x,i)=><g key={x} stroke="#ffd475" opacity=".91">
      {Array.from({length:14},(_,j)=>{
        const t=(j+1)/15;
        return <path key={j} d={'M'+(x+155*t)+' 209v'+((i===1?1:-1)*138*t*(1-t)-4)}/>
      })}
    </g>)}
    <g fill="none">
      <path d={dragon} stroke="#aa5628" strokeWidth="13"/>
      <path d={dragon} stroke="url(#gold)" strokeWidth="10"/>
      <path d={dragon} stroke="#b96232" strokeWidth="7" strokeDasharray="1.5 6"/>
      <path d={dragon} stroke="#fff19c" strokeWidth="2" transform="translate(0 -4)"/>
    </g>
    <g transform="translate(694 166) rotate(-10)">
      <path fill="url(#gold)" stroke="#ffd867" strokeLinejoin="round" d="M-6 8L-14-5 -35-19 -12-15 -26-32 -5-21 -10-35 6-22 17-24 26-15 47-14 43-3 24-6 36 3 17 0 4-4Z"/>
      <path fill="#853718" d="M9-19l11 4-5 3zM-11-12l15 5-6 6z"/>
      <path stroke="#ffe495" strokeWidth="2" fill="none" d="M38-12Q65-36 81-17M26-15Q13-42-18-46M2-20L-29-45l-14-2"/>
    </g>
    <g fill="none" stroke="#263556" strokeWidth="2" strokeLinecap="round">
      <path d="M406 86q9-2 13 4q3-8 12-10M437 72q7-1 10 3q2-6 8-7M460 87q4-1 8 2q3-5 7-5"/>
    </g>
  </svg>;
});
