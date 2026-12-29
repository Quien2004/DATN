import React, { useState, useEffect } from "react";
import { View, Text, Pressable } from "react-native";

async function api(path, body) {
  const res = await fetch("/station/push/" + path, body ? {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)
  } : {cache:"no-store"});
  if (!res.ok) throw Error("Subscription unavailable");
  return res.json();
}

export default function PushSettings({ en }) {
  const t = (vi, english) => en ? english : vi;
  const supported = typeof navigator !== "undefined" && "serviceWorker" in navigator &&
    typeof PushManager !== "undefined" && typeof Notification !== "undefined";
  const [enabled,setEnabled]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  useEffect(()=>{
    if (!supported) return;
    navigator.serviceWorker.ready.then(r=>r.pushManager.getSubscription()).then(sub=>setEnabled(!!sub)).catch(()=>setError(true));
  },[supported]);
  async function toggle(){
    setBusy(true);setError(false);
    try{
      if(!enabled && await Notification.requestPermission() !== "granted") throw Error("Permission");
      const reg=await navigator.serviceWorker.ready;
      let sub=await reg.pushManager.getSubscription();
      if(enabled) {
        if(sub){
          await api("remove",{endpoint:sub.endpoint});
          await sub.unsubscribe();
        }
        setEnabled(false);
      }else{
        const {key}=await api("key");
        const created=!sub;
        sub = sub || await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(key)});
        try {await api("subscribe",sub.toJSON());}
        catch(e){if(created) await sub.unsubscribe();throw e;}
        setEnabled(true);
      }
    }catch{setError(true);}finally{setBusy(false);}
  }
  return <View style={{gap:10}}>
    <Text style={{fontSize:16,fontWeight:"700",color:"#ffffff"}}>{t("Cảnh báo bụi khi đóng app","Background dust alerts")}</Text>
    <Text style={{fontSize:15,lineHeight:22,color:"#ffffff"}}>{supported ?
      t("Nhận thông báo khi trạm phát hiện bụi cao, bụi tăng đột biến hoặc dự báo AQI vượt 100 trong 1–3 giờ tới. Khi bật, máy chủ lưu đăng ký thông báo của thiết bị.", "Receive alerts about high dust, sudden spikes and forecast AQI above 100 in the next 1–3 hours. Enabling saves a push subscription on the server.") :
      t("Trên iPhone, mở bằng Safari, chọn Chia sẻ → Thêm vào MH chính rồi mở từ biểu tượng Nhịp Thở. Trình duyệt cần hỗ trợ thông báo web.", "On iPhone, add this page to your Home Screen from Safari, then launch the icon. Requires Web Push support.")}</Text>
    {supported && <Pressable accessibilityRole="button" disabled={busy} onPress={toggle} style={{padding:14,backgroundColor:"#126957",borderRadius:16}}>
      <Text style={{color:"white",fontWeight:"700",textAlign:"center"}}>{busy ? "…" : enabled ? t("Tắt thông báo","Disable alerts") : t("Bật thông báo","Enable alerts")}</Text>
    </Pressable>}
    {error && <Text style={{color:"#fff1c7"}}>{t("Chưa cập nhật được. Kiểm tra kết nối và quyền thông báo rồi thử lại.","Check your connection and notification permissions and try again.")}</Text>}
  </View>
}
