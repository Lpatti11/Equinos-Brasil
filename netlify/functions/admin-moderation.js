const json=(statusCode,body)=>({
  statusCode,
  headers:{"Content-Type":"application/json","Cache-Control":"no-store"},
  body:JSON.stringify(body)
});

const allowedReportStatuses=new Set(["reviewing","resolved","dismissed"]);
const allowedVerificationStatuses=new Set(["approved","rejected"]);
const allowedListingStatuses=new Set(["active","paused","rejected"]);
const allowedSupportStatuses=new Set(["reviewing","resolved","rejected"]);
const allowedBlockDays=new Set([1,7,30,3650]);
const {sendNotification,logOperational}=require("./lib/operations");

exports.handler=async event=>{
  if(event.httpMethod!=="POST")return json(405,{error:"Método não permitido."});

  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const authorization=event.headers.authorization||event.headers.Authorization||"";
  if(!supabaseUrl||!serviceKey)return json(500,{error:"Supabase não configurado no servidor."});

  const serviceHeaders={
    apikey:serviceKey,
    Authorization:`Bearer ${serviceKey}`,
    "Content-Type":"application/json"
  };
  const rest=async(path,{method="GET",body,prefer}={})=>{
    const response=await fetch(`${supabaseUrl}/rest/v1/${path}`,{
      method,
      headers:{...serviceHeaders,...(prefer?{Prefer:prefer}:{})},
      body:body===undefined?undefined:JSON.stringify(body)
    });
    const text=await response.text();
    if(!response.ok)throw new Error(text||`Supabase respondeu ${response.status}.`);
    return text?JSON.parse(text):null;
  };

  try{
    const userResponse=await fetch(`${supabaseUrl}/auth/v1/user`,{
      headers:{apikey:serviceKey,Authorization:authorization}
    });
    if(!userResponse.ok)return json(401,{error:"Entre novamente."});
    const current=await userResponse.json();
    const [profile]=await rest(`profiles?id=eq.${encodeURIComponent(current.id)}&select=role`);
    if(profile?.role!=="admin")return json(403,{error:"Acesso permitido somente para administradores."});

    let input={};
    try{input=JSON.parse(event.body||"{}")}catch{return json(400,{error:"Dados administrativos inválidos."})}
    const action=input.action||"list";

    const writeAudit=async(targetType,targetId,details={})=>{
      await rest("admin_audit_logs",{method:"POST",body:{
        admin_id:current.id,
        action,
        target_type:targetType,
        target_id:String(targetId||""),
        details
      }});
    };
    const notifySafe=async(options)=>{
      try{return await sendNotification({supabaseUrl,serviceKey,...options})}
      catch(error){
        await logOperational({supabaseUrl,serviceKey,source:"admin-notification",message:error.message,userId:options.userId,context:{eventKey:options.eventKey,template:options.template}});
        return{status:"failed"};
      }
    };

    if(action==="list"){
      const [reports,verifications,listings,profiles,payments,auditLogs,operationalLogs,notifications,supportRequests]=await Promise.all([
        rest("reports?select=id,reporter_id,reported_user_id,listing_id,reason,status,created_at,reviewed_at,resolution_notes&order=created_at.desc&limit=100"),
        rest("verification_requests?select=id,user_id,document_reference,notes,status,created_at,reviewed_at,review_notes&order=created_at.desc&limit=100"),
        rest("listings?select=id,seller_id,name,sale_type,status,rejection_reason,created_at&order=created_at.desc&limit=100"),
        rest("profiles?select=id,name,role,verified,blocked_until,created_at&order=created_at.desc&limit=200"),
        rest("payments?select=id,user_id,status,amount,currency,created_at,updated_at&order=created_at.desc&limit=100"),
        rest("admin_audit_logs?select=id,admin_id,action,target_type,target_id,details,created_at&order=created_at.desc&limit=100"),
        rest("operational_logs?select=id,level,source,message,user_id,context,resolved_at,created_at&order=created_at.desc&limit=100"),
        rest("notification_deliveries?select=id,event_key,user_id,template,status,error_message,created_at,updated_at&order=created_at.desc&limit=100"),
        rest("support_requests?select=id,user_id,payment_id,type,subject,message,status,resolution_notes,created_at,updated_at&order=created_at.desc&limit=100")
      ]);
      const now=Date.now();
      return json(200,{
        reports,verifications,listings,profiles,payments,auditLogs,operationalLogs,notifications,supportRequests,
        summary:{
          openReports:reports.filter(item=>["open","reviewing"].includes(item.status)).length,
          pendingVerifications:verifications.filter(item=>item.status==="pending").length,
          activeListings:listings.filter(item=>item.status==="active").length,
          pausedListings:listings.filter(item=>item.status==="paused").length,
          rejectedListings:listings.filter(item=>item.status==="rejected").length,
          blockedUsers:profiles.filter(item=>item.blocked_until&&new Date(item.blocked_until).getTime()>now).length,
          pendingPayments:payments.filter(item=>item.status==="pending").length,
          unresolvedErrors:operationalLogs.filter(item=>!item.resolved_at&&["error","critical"].includes(item.level)).length,
          failedNotifications:notifications.filter(item=>item.status==="failed").length,
          openSupportRequests:supportRequests.filter(item=>["open","reviewing"].includes(item.status)).length
        }
      });
    }

    const notes=String(input.notes||"").trim().slice(0,1000);

    if(action==="update-report"){
      const reportId=Number(input.reportId),status=String(input.status||"");
      if(!Number.isInteger(reportId)||!allowedReportStatuses.has(status))return json(400,{error:"Ação de denúncia inválida."});
      const updated=await rest(`reports?id=eq.${reportId}`,{method:"PATCH",prefer:"return=representation",body:{status,resolution_notes:notes||null,reviewed_by:current.id,reviewed_at:new Date().toISOString()}});
      if(!updated?.length)return json(404,{error:"Denúncia não encontrada."});
      await writeAudit("report",reportId,{status,notes});
      await notifySafe({
        eventKey:`report:${reportId}:${status}`,userId:updated[0].reporter_id,template:"report-updated",
        subject:"Sua denúncia foi atualizada",
        body:`A denúncia enviada ao Equino Brasil agora está com o status: ${status}. ${notes||""}`,
        actionLabel:"Abrir Equino Brasil",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
        metadata:{reportId,status}
      });
      return json(200,{updated:true});
    }

    if(action==="update-verification"){
      const requestId=Number(input.requestId),status=String(input.status||"");
      if(!Number.isInteger(requestId)||!allowedVerificationStatuses.has(status))return json(400,{error:"Ação de verificação inválida."});
      const [request]=await rest(`verification_requests?id=eq.${requestId}&select=user_id`);
      if(!request)return json(404,{error:"Solicitação não encontrada."});
      await rest(`verification_requests?id=eq.${requestId}`,{method:"PATCH",body:{status,review_notes:notes||null,reviewed_by:current.id,reviewed_at:new Date().toISOString()}});
      await rest(`profiles?id=eq.${encodeURIComponent(request.user_id)}`,{method:"PATCH",body:{verified:status==="approved"}});
      await writeAudit("verification",requestId,{status,userId:request.user_id,notes});
      await notifySafe({
        eventKey:`verification:${requestId}:${status}`,userId:request.user_id,template:"verification-updated",
        subject:status==="approved"?"Sua conta foi verificada":"Atualização sobre sua solicitação de verificação",
        body:status==="approved"?"Sua verificação de criador ou haras foi aprovada. O selo já aparecerá nos seus anúncios.":`Sua solicitação não foi aprovada neste momento. ${notes||""}`,
        actionLabel:"Abrir minha conta",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
        metadata:{requestId,status}
      });
      return json(200,{updated:true});
    }

    if(action==="update-listing"){
      const listingId=Number(input.listingId),status=String(input.status||"");
      if(!Number.isInteger(listingId)||!allowedListingStatuses.has(status))return json(400,{error:"Ação de anúncio inválida."});
      if(status==="rejected"&&notes.length<5)return json(400,{error:"Informe o motivo da rejeição."});
      const updated=await rest(`listings?id=eq.${listingId}`,{method:"PATCH",prefer:"return=representation",body:{status,rejection_reason:status==="rejected"?notes:null}});
      if(!updated?.length)return json(404,{error:"Anúncio não encontrado."});
      await writeAudit("listing",listingId,{status,notes});
      await notifySafe({
        eventKey:`listing-moderation:${listingId}:${status}`,userId:updated[0].seller_id,template:"listing-moderation",
        subject:"Seu anúncio recebeu uma atualização",
        body:`O anúncio ${updated[0].name} agora está com o status: ${status}. ${notes||""}`,
        actionLabel:"Abrir minha conta",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
        metadata:{listingId,status}
      });
      return json(200,{updated:true});
    }

    if(action==="update-user"){
      const userId=String(input.userId||"");
      const operation=String(input.operation||"");
      if(!/^[0-9a-f-]{36}$/i.test(userId)||userId===current.id)return json(400,{error:"Conta não pode ser alterada."});
      const [target]=await rest(`profiles?id=eq.${encodeURIComponent(userId)}&select=role`);
      if(!target)return json(404,{error:"Conta não encontrada."});
      if(target.role==="admin")return json(400,{error:"Contas administrativas não podem ser alteradas por este painel."});
      let changes={};
      if(operation==="block"){
        const days=Number(input.days);
        if(!allowedBlockDays.has(days))return json(400,{error:"Prazo de bloqueio inválido."});
        changes.blocked_until=new Date(Date.now()+days*86400000).toISOString();
      }else if(operation==="unblock")changes.blocked_until=null;
      else if(operation==="verify")changes.verified=true;
      else if(operation==="unverify")changes.verified=false;
      else return json(400,{error:"Ação de conta inválida."});
      await rest(`profiles?id=eq.${encodeURIComponent(userId)}`,{method:"PATCH",body:changes});
      await writeAudit("user",userId,{operation,...changes});
      await notifySafe({
        eventKey:`account:${userId}:${operation}:${changes.blocked_until||"now"}`,userId,template:"account-updated",
        subject:"Sua conta recebeu uma atualização",
        body:operation==="block"?`Sua conta foi temporariamente bloqueada até ${new Date(changes.blocked_until).toLocaleString("pt-BR")}.`:operation==="unblock"?"O bloqueio da sua conta foi removido.":operation==="verify"?"Sua conta foi marcada como verificada.":"A verificação da sua conta foi removida.",
        actionLabel:"Abrir Equino Brasil",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
        metadata:{operation}
      });
      return json(200,{updated:true});
    }

    if(action==="update-support"){
      const requestId=Number(input.requestId),status=String(input.status||"");
      if(!Number.isInteger(requestId)||!allowedSupportStatuses.has(status))return json(400,{error:"Ação de suporte inválida."});
      if(["resolved","rejected"].includes(status)&&notes.length<5)return json(400,{error:"Informe uma observação para concluir a solicitação."});
      const updated=await rest(`support_requests?id=eq.${requestId}`,{method:"PATCH",prefer:"return=representation",body:{
        status,resolution_notes:notes||null,reviewed_by:current.id,reviewed_at:new Date().toISOString(),updated_at:new Date().toISOString()
      }});
      if(!updated?.length)return json(404,{error:"Solicitação não encontrada."});
      const request=updated[0];
      if(request.type==="refund"&&request.payment_id){
        await rest(`payments?id=eq.${request.payment_id}`,{method:"PATCH",body:{refund_status:status,updated_at:new Date().toISOString()}});
      }
      await writeAudit("support-request",requestId,{status,notes,type:request.type,paymentId:request.payment_id});
      if(request.user_id)await notifySafe({
        eventKey:`support:${requestId}:${status}`,userId:request.user_id,template:"support-updated",
        subject:"Sua solicitação recebeu uma atualização",
        body:`O protocolo #${requestId} agora está com o status: ${status}. ${notes||""}`,
        actionLabel:"Abrir minha conta",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
        metadata:{requestId,status}
      });
      return json(200,{updated:true});
    }

    if(action==="resolve-log"){
      const logId=Number(input.logId);
      if(!Number.isInteger(logId))return json(400,{error:"Incidente inválido."});
      const updated=await rest(`operational_logs?id=eq.${logId}`,{method:"PATCH",prefer:"return=representation",body:{resolved_at:new Date().toISOString(),resolved_by:current.id}});
      if(!updated?.length)return json(404,{error:"Incidente não encontrado."});
      await writeAudit("operational-log",logId,{resolved:true});
      return json(200,{updated:true});
    }

    return json(400,{error:"Ação administrativa inválida."});
  }catch(error){
    console.error("Admin moderation failed",error);
    await logOperational({supabaseUrl,serviceKey,source:"admin-moderation",message:error.message});
    return json(500,{error:"Não foi possível concluir a ação de moderação."});
  }
};
