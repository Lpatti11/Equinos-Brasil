const cleanText=(value,limit=1000)=>String(value??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,limit);
const safeMessage=(value,limit=1000)=>cleanText(value,limit)
  .replace(/Bearer\s+[A-Za-z0-9._-]+/gi,"Bearer [redacted]")
  .replace(/\b(?:sb_secret_|APP_USR-|re_)[A-Za-z0-9_-]+\b/g,"[redacted]")
  .replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,"[redacted]");
const safeContext=value=>{
  if(!value||typeof value!=="object")return{};
  const blocked=/token|secret|password|authorization|cookie|apikey|email/i;
  return Object.fromEntries(Object.entries(value).filter(([key])=>!blocked.test(key)).slice(0,30).map(([key,item])=>[
    cleanText(key,80),
    typeof item==="object"?cleanText(JSON.stringify(item),1000):cleanText(item,1000)
  ]));
};
const headers=serviceKey=>({apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"});

async function logOperational({supabaseUrl,serviceKey,level="error",source,message,userId=null,context={}}){
  if(!supabaseUrl||!serviceKey)return false;
  try{
    const response=await fetch(`${supabaseUrl}/rest/v1/operational_logs`,{
      method:"POST",
      headers:headers(serviceKey),
      body:JSON.stringify({level,source:cleanText(source,120),message:safeMessage(message,1000),user_id:userId||null,context:safeContext(context)})
    });
    return response.ok;
  }catch{return false}
}

async function authUser(supabaseUrl,serviceKey,userId){
  if(!userId)return null;
  const response=await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,{
    headers:headers(serviceKey)
  });
  return response.ok?response.json():null;
}

const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const emailHtml=({title,body,actionLabel,actionUrl})=>`<!doctype html><html><body style="margin:0;background:#f6f1e7;font-family:Arial,sans-serif;color:#18201b"><div style="max-width:600px;margin:32px auto;background:#fffdf9;border-radius:14px;padding:32px"><h1 style="color:#173c2b;font-size:28px">${escapeHtml(title)}</h1><p style="line-height:1.65">${escapeHtml(body)}</p>${actionUrl?`<p><a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#173c2b;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold">${escapeHtml(actionLabel||"Abrir Equino Brasil")}</a></p>`:""}<p style="color:#6f756f;font-size:12px;margin-top:30px">Equino Brasil · Plataforma de conexão entre vendedores e compradores.</p></div></body></html>`;

async function sendNotification({supabaseUrl,serviceKey,eventKey,userId=null,recipientEmail=null,template,subject,body,actionLabel,actionUrl,metadata={}}){
  if(!supabaseUrl||!serviceKey||!eventKey||(!userId&&!recipientEmail))return{status:"skipped"};
  const delivery={event_key:cleanText(eventKey,250),user_id:userId||null,template:cleanText(template,100),metadata:safeContext(metadata)};
  const claim=await fetch(`${supabaseUrl}/rest/v1/notification_deliveries`,{
    method:"POST",
    headers:{...headers(serviceKey),Prefer:"return=representation"},
    body:JSON.stringify(delivery)
  });
  if(claim.status===409)return{status:"duplicate"};
  if(!claim.ok)throw new Error(`Não foi possível registrar notificação: ${await claim.text()}`);

  const resendKey=process.env.RESEND_API_KEY;
  const from=process.env.NOTIFICATION_FROM_EMAIL;
  if(!resendKey||!from){
    await fetch(`${supabaseUrl}/rest/v1/notification_deliveries?event_key=eq.${encodeURIComponent(delivery.event_key)}`,{
      method:"PATCH",headers:headers(serviceKey),body:JSON.stringify({status:"skipped",error_message:"Serviço de e-mail não configurado.",updated_at:new Date().toISOString()})
    });
    return{status:"skipped"};
  }

  try{
    const recipient=recipientEmail?{email:recipientEmail}:await authUser(supabaseUrl,serviceKey,userId);
    if(!recipient?.email)throw new Error("Destinatário da notificação não possui e-mail.");
    const response=await fetch("https://api.resend.com/emails",{
      method:"POST",
      headers:{Authorization:`Bearer ${resendKey}`,"Content-Type":"application/json","Idempotency-Key":delivery.event_key},
      body:JSON.stringify({from,to:[recipient.email],subject:cleanText(subject,200),html:emailHtml({title:subject,body,actionLabel,actionUrl})})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.message||"Provedor recusou o e-mail.");
    await fetch(`${supabaseUrl}/rest/v1/notification_deliveries?event_key=eq.${encodeURIComponent(delivery.event_key)}`,{
      method:"PATCH",headers:headers(serviceKey),body:JSON.stringify({status:"sent",provider_id:result.id||null,updated_at:new Date().toISOString()})
    });
    return{status:"sent",id:result.id};
  }catch(error){
    await fetch(`${supabaseUrl}/rest/v1/notification_deliveries?event_key=eq.${encodeURIComponent(delivery.event_key)}`,{
      method:"PATCH",headers:headers(serviceKey),body:JSON.stringify({status:"failed",error_message:cleanText(error.message,1000),updated_at:new Date().toISOString()})
    });
    await logOperational({supabaseUrl,serviceKey,level:"error",source:"email-notification",message:error.message,userId,context:{eventKey,template}});
    return{status:"failed"};
  }
}

module.exports={logOperational,sendNotification,safeContext,cleanText,safeMessage};
