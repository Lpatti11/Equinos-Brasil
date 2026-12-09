const {sendNotification,logOperational,cleanText}=require("./lib/operations");

const json=(statusCode,body)=>({
  statusCode,
  headers:{"Content-Type":"application/json","Cache-Control":"no-store"},
  body:JSON.stringify(body)
});

exports.handler=async event=>{
  if(event.httpMethod!=="POST")return json(405,{error:"Método não permitido."});
  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const authorization=event.headers.authorization||event.headers.Authorization||"";
  if(!supabaseUrl||!serviceKey)return json(500,{error:"Chat não configurado no servidor."});
  const headers={apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"};
  const rest=async(path,{method="GET",body,prefer}={})=>{
    const response=await fetch(`${supabaseUrl}/rest/v1/${path}`,{method,headers:{...headers,...(prefer?{Prefer:prefer}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const text=await response.text();
    if(!response.ok)throw new Error(text||`Supabase respondeu ${response.status}.`);
    return text?JSON.parse(text):null;
  };
  let senderId=null;
  try{
    const userResponse=await fetch(`${supabaseUrl}/auth/v1/user`,{headers:{apikey:serviceKey,Authorization:authorization}});
    if(!userResponse.ok)return json(401,{error:"Entre novamente para enviar mensagens."});
    const sender=await userResponse.json();
    senderId=sender.id;
    let input={};
    try{input=JSON.parse(event.body||"{}")}catch{return json(400,{error:"Mensagem inválida."})}
    const listingId=Number(input.listingId),recipientId=String(input.recipientId||""),body=cleanText(input.body,2000);
    const media=input.media&&typeof input.media==="object"?input.media:null;
    if(!Number.isInteger(listingId)||!/^[0-9a-f-]{36}$/i.test(recipientId)||recipientId===sender.id)return json(400,{error:"Destinatário ou anúncio inválido."});
    if(!body&&!media?.path)return json(400,{error:"Digite uma mensagem ou envie um arquivo."});
    if(media?.path&&!String(media.path).startsWith(`${sender.id}/`))return json(400,{error:"O arquivo enviado não pertence à sua conta."});
    if(media?.type&&!["image","video"].includes(media.type))return json(400,{error:"Tipo de arquivo não permitido."});

    const [[profile],[listing],blocks]=await Promise.all([
      rest(`profiles?id=eq.${encodeURIComponent(sender.id)}&select=blocked_until`),
      rest(`listings?id=eq.${listingId}&select=id,seller_id,name,status`),
      rest(`user_blocks?or=(and(blocker_id.eq.${sender.id},blocked_id.eq.${recipientId}),and(blocker_id.eq.${recipientId},blocked_id.eq.${sender.id}))&select=blocker_id&limit=1`)
    ]);
    if(!profile||profile.blocked_until&&new Date(profile.blocked_until).getTime()>Date.now())return json(403,{error:"Sua conta está temporariamente bloqueada."});
    if(!listing||![sender.id,recipientId].includes(listing.seller_id))return json(403,{error:"Esta conversa não pertence ao anúncio informado."});
    if(blocks?.length)return json(403,{error:"Não é possível enviar mensagens nesta conversa."});

    const inserted=await rest("messages",{method:"POST",prefer:"return=representation",body:{
      listing_id:listingId,
      sender_id:sender.id,
      recipient_id:recipientId,
      body,
      media_url:media?.path||null,
      media_type:media?.type||null,
      media_name:cleanText(media?.name,255)||null
    }});
    const message=inserted?.[0];
    if(!message)throw new Error("Mensagem não foi registrada.");

    try{
      await sendNotification({
        supabaseUrl,serviceKey,eventKey:`message:${message.id}`,userId:recipientId,template:"new-message",
        subject:"Você recebeu uma nova mensagem no Equino Brasil",
        body:`Há uma nova mensagem sobre ${listing.name}. Entre na sua conta para visualizar e responder.`,
        actionLabel:"Abrir minhas mensagens",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
        metadata:{messageId:message.id,listingId}
      });
    }catch(error){
      await logOperational({supabaseUrl,serviceKey,source:"message-notification",message:error.message,userId:recipientId,context:{messageId:message.id,listingId}});
    }
    return json(201,{message});
  }catch(error){
    console.error("Send message failed",error);
    await logOperational({supabaseUrl,serviceKey,source:"send-message",message:error.message,userId:senderId});
    return json(500,{error:"Não foi possível enviar a mensagem agora."});
  }
};
