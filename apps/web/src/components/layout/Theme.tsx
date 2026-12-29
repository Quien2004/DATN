'use client';

import {Sun, Moon} from 'lucide-react';

export function Theme(){
  function toggle(){
    const root=document.documentElement;
    const theme=root.dataset.theme==='light'?'dark':'light';
    root.dataset.theme=theme;
    try { localStorage.setItem('@nhiptho/theme',theme) } catch { /* session only */ }
  }
  return <button className="theme" onClick={toggle}>
    <span className="to-light" title="Chế độ sáng"><Sun size={20}/><span className="sr-only">Chế độ sáng</span></span>
    <span className="to-dark" title="Chế độ tối"><Moon size={20}/><span className="sr-only">Chế độ tối</span></span>
  </button>;
}
