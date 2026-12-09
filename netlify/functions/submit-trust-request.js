const {sendNotification,logOperational,cleanText}=require("./lib/operations");

const json=(statusCode,body)=>({statusCode,headers:{"Content-Type":"application/json","Cache-Control":"no-store"},body:JSON.stringify(body)});

exports.handler=async event=>{
  if(event.httpMethod!=="POST")return json(405,{error:"Método não permitido."});
  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const authorization=event.headers.authorization||event.headers.Authorization||"";
  if(!supabaseUrl||!serviceKey)return json(500,{error:"Serviço não configurado."});
  const headers={apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"};
  const rest=async(path,{method="GET",body,prefer}={})=>{
    const response=await fetch(`${supabaseUrl}/rest/v1/${path}`,{method,headers:{...headers,...(prefer?{Prefer:prefer}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const text=await response.text();
    if(!response.ok)throw new Error(text||`Supabase respondeu ${response.status}.`);
    return text?JSON.parse(text):null;
  };
  let userId=null;
  try{
    const userResponse=await fetch(`${supabaseUrl}/auth/v1/user`,{headers:{apikey:serviceKey,Authorization:authorization}});
    if(!userResponse.ok)return json(401,{error:"Entre novamente."});
    const user=await userResponse.json();userId=user.id;
    let input={};try{input=JSON.parse(event.body||"{}")}catch{return json(400,{error:"Dados inválidos."})}
    const type=String(input.type||"");
    let record=null;
    if(type==="report"){
      const reason=cleanText(input.reason,1000),listingId=input.listingId?Number(input.listingId):null,reportedUserId=input.userId?String(input.userId):null;
      if(reason.length<5||listingId!==null&&!Number.isInteger(listingId)||reportedUserId&&!/^[0-9a-f-]{36}$/i.test(reportedUserId))return json(400,{error:"Denúncia inválida."});
      [record]=await rest("reports",{method:"POST",prefer:"return=representation",body:{reporter_id:user.id,listing_id:listingId,reported_user_id:reportedUserId,reason}});
    }else if(type==="verification"){
      const documentReference=cleanText(input.documentReference,500),notes=cleanText(input.notes,2000);
      if(!documentReference)return json(400,{error:"Informe a referência do documento."});
      [record]=await rest("verification_requests",{method:"POST",prefer:"return=representation",body:{user_id:user.id,document_reference:documentReference,notes:notes||null}});
    }else return json(400,{error:"Tipo de solicitação inválido."});
    if(!record)throw new Error("Solicitação não registrada.");
    if(process.env.ADMIN_ALERT_EMAIL){
      try{
        await sendNotification({
          supabaseUrl,serviceKey,eventKey:`admin-alert:${type}:${record.id}`,recipientEmail:process.env.ADMIN_ALERT_EMAIL,template:`admin-${type}`,
          subject:type==="report"?"Nova denúncia no Equino Brasil":"Nova solicitação de verificação",
          body:type==="report"?"Uma nova denúncia precisa ser analisada no painel administrativo.":"Uma nova solicitação de verificação precisa ser analisada no painel administrativo.",
          actionLabel:"Abrir painel administrativo",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
          metadata:{type,recordId:record.id}
        });
      }catch(error){
        await logOperational({supabaseUrl,serviceKey,source:"admin-alert-notification",message:error.message,userId:user.id,context:{type,recordId:record.id}});
      }
    }
    return json(201,{created:true});
  }catch(error){
    console.error("Trust request failed",error);
    await logOperational({supabaseUrl,serviceKey,source:"submit-trust-request",message:error.message,userId});
    return json(500,{error:"Não foi possível enviar sua solicitação agora."});
  }
};
