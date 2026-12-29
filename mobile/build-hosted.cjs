const fs = require("node:fs");
const {PNG} = require("pngjs");
const dir = "dist/";
const file = dir+"index.html";
const icons = [192,512].map(size=>{
  const img = new PNG({width:size,height:size});
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const u=x/size,v=y/size;
    const sun=(u-.62)**2+(v-.35)**2<.125**2;
    const wave=[0,1,2].some(i=>Math.abs(v-.49-.09*i-.036*Math.sin(9*u))<.021 && Math.abs(u-.5)<.316-i*.05);
    const rgb=wave ? [201,255,247] : sun ? [255,216,115] : [10,103-65*v,160-70*v];
    img.data.set([...rgb,255],4*(y*size+x));
  }
  const src="icon-"+size+".png";
  fs.writeFileSync(dir+src,PNG.sync.write(img));
  return {src,sizes:size+"x"+size,type:"image/png"};
});
fs.writeFileSync(dir+"manifest.webmanifest",JSON.stringify({
  name:"Nhịp Thở",short_name:"Nhịp Thở",start_url:"/",scope:"/",lang:"vi",
  display:"standalone",background_color:"#0a2139",theme_color:"#0a2139",icons
}));
const html=fs.readFileSync(file,"utf8").replace("</head>",[
  '<meta name="theme-color" content="#0a2139">',
  '<link rel="manifest" href="/manifest.webmanifest">',
  '<link rel="apple-touch-icon" href="/icon-192.png">',
  '<script defer src="/register.js"></script></head>'
].join("\n"));
fs.writeFileSync(file,html);
fs.writeFileSync(dir+"register.js",'if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");');
if(!fs.existsSync(dir+"sw.js") || !html.includes("manifest.webmanifest")) throw Error("Missing web app assets");
