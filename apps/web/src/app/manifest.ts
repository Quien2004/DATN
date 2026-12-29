import type {MetadataRoute} from 'next';
export default function manifest():MetadataRoute.Manifest{
  return {name:'Nhịp Thở',short_name:'Nhịp Thở',lang:'vi',start_url:'/',scope:'/',display:'standalone',background_color:'#0b1326',theme_color:'#0f1a30',icons:[192,512].map(n=>({src:'/icon-'+n+'.png',sizes:n+'x'+n,type:'image/png'}))};
}
