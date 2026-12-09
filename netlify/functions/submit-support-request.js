const {sendNotification,logOperational,cleanText}=require("./lib/operations");

const json=(statusCode,body)=>({
  statusCode,
  headers:{"Content-Type":"application/json","Cache-Control":"no-store"},
  body:JSON.stringify(body)
});
const allowedTypes=new Set(["technical","account","privacy","refund"]);

exports.handler=async event=>{
  if(event.httpMethod!=="POST")return json(405,{error:"Método não permitido."});
  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const authorization=event.headers.authorization||event.headers.Authorization||"";
  if(!supabaseUrl||!serviceKey)return json(500,{error:"Serviço não configurado."});
  const headers={apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"};
  const rest=async(path,{method="GET",body,prefer}={})=>{
    const response=await fetch(`${supabaseUrl}/rest/v1/${path}`,{
      method,headers:{...headers,...(prefer?{Prefer:prefer}:{})},
      body:body===undefined?undefined:JSON.stringify(body)
    });
    const text=await response.text();
    if(!response.ok)throw new Error(text||`Supabase respondeu ${response.status}.`);
    return text?JSON.parse(text):[];
  };
  let userId=null;

  try{
    const userResponse=await fetch(`${supabaseUrl}/auth/v1/user`,{headers:{apikey:serviceKey,Authorization:authorization}});
    if(!userResponse.ok)return json(401,{error:"Entre novamente."});
    const user=await userResponse.json();userId=user.id;
    let input={};try{input=JSON.parse(event.body||"{}")}catch{return json(400,{error:"Dados inválidos."})}

    if(input.action==="list"){
      const requests=await rest(`support_requests?user_id=eq.${encodeURIComponent(user.id)}&select=id,type,subject,message,status,resolution_notes,payment_id,created_at,updated_at&order=created_at.desc&limit=100`);
      return json(200,{requests});
    }

    if(input.action!=="create")return json(400,{error:"Ação inválida."});
    const type=String(input.type||"");
    const subject=cleanText(input.subject,160);
    const message=cleanText(input.message,3000);
    const paymentId=input.paymentId?Number(input.paymentId):null;
    if(!allowedTypes.has(type)||subject.length<3||message.length<10)return json(400,{error:"Preencha o assunto e descreva a solicitação com mais detalhes."});

    const [profile]=await rest(`profiles?id=eq.${encodeURIComponent(user.id)}&select=blocked_until`);
    if(!profile||profile.blocked_until&&new Date(profile.blocked_until).getTime()>Date.now())return json(403,{error:"Esta conta não pode abrir solicitações agora."});
    const recent=await rest(`support_requests?user_id=eq.${encodeURIComponent(user.id)}&created_at=gte.${encodeURIComponent(new Date(Date.now()-86400000).toISOString())}&select=id&limit=10`);
    if(recent.length>=10)return json(429,{error:"Limite diário de solicitações atingido."});

    if(type==="refund"){
      if(!Number.isInteger(paymentId))return json(400,{error:"Pagamento inválido."});
      const [payment]=await rest(`payments?id=eq.${paymentId}&user_id=eq.${encodeURIComponent(user.id)}&select=id,status,refund_status`);
      if(!payment)return json(404,{error:"Pagamento não encontrado."});
      if(payment.status!=="approved")return json(400,{error:"Somente pagamentos aprovados podem receber solicitação de reembolso."});
      if(["requested","reviewing","resolved","refunded"].includes(payment.refund_status))return json(409,{error:"Já existe uma solicitação de reembolso para esta cobrança."});
    }

    const [record]=await rest("support_requests",{method:"POST",prefer:"return=representation",body:{
      user_id:user.id,payment_id:type==="refund"?paymentId:null,type,subject,message
    }});
    if(type==="refund")await rest(`payments?id=eq.${paymentId}`,{method:"PATCH",body:{refund_status:"requested",updated_at:new Date().toISOString()}});

    if(process.env.ADMIN_ALERT_EMAIL){
      try{
        await sendNotification({
          supabaseUrl,serviceKey,eventKey:`admin-support:${record.id}`,recipientEmail:process.env.ADMIN_ALERT_EMAIL,template:"admin-support",
          subject:type==="refund"?"Novo pedido de reembolso":"Nova solicitação de suporte",
          body:`Uma nova solicitação foi aberta: ${subject}.`,
          actionLabel:"Abrir painel administrativo",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
          metadata:{requestId:record.id,type}
        });
      }catch(error){
        await logOperational({supabaseUrl,serviceKey,source:"support-admin-notification",message:error.message,userId:user.id,context:{requestId:record.id}});
      }
    }
    return json(201,{created:true,request:record});
  }catch(error){
    console.error("Support request failed",error);
    await logOperational({supabaseUrl,serviceKey,source:"submit-support-request",message:error.message,userId});
    return json(500,{error:"Não foi possível registrar sua solicitação agora."});
  }
};
