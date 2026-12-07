const {sendNotification,logOperational}=require("./lib/operations");

exports.handler=async()=>{
  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!supabaseUrl||!serviceKey)return{statusCode:500,body:"Monitoring is not configured"};
  const headers={apikey:serviceKey,Authorization:`Bearer ${serviceKey}`};
  const load=async path=>{
    const response=await fetch(`${supabaseUrl}/rest/v1/${path}`,{headers});
    if(!response.ok)throw new Error(await response.text());
    return response.json();
  };
  try{
    const oneHourAgo=new Date(Date.now()-3600000).toISOString();
    const oneDayAgo=new Date(Date.now()-86400000).toISOString();
    const [stuckPayments,failedNotifications,unresolvedErrors]=await Promise.all([
      load(`payments?status=eq.pending&created_at=lt.${encodeURIComponent(oneHourAgo)}&select=id&limit=100`),
      load(`notification_deliveries?status=eq.failed&created_at=gte.${encodeURIComponent(oneDayAgo)}&select=id&limit=100`),
      load(`operational_logs?resolved_at=is.null&level=in.(error,critical)&created_at=gte.${encodeURIComponent(oneDayAgo)}&select=id&limit=100`)
    ]);
    const issues={
      stuckPayments:stuckPayments.length,
      failedNotifications:failedNotifications.length,
      unresolvedErrors:unresolvedErrors.length
    };
    const total=Object.values(issues).reduce((sum,value)=>sum+value,0);
    if(total){
      await logOperational({supabaseUrl,serviceKey,level:"warning",source:"site-health-monitor",message:`Monitor encontrou ${total} pendência(s) operacional(is).`,context:issues});
      if(process.env.ADMIN_ALERT_EMAIL){
        const slot=Math.floor(new Date().getUTCHours()/6);
        await sendNotification({
          supabaseUrl,serviceKey,eventKey:`health-alert:${new Date().toISOString().slice(0,10)}:${slot}`,recipientEmail:process.env.ADMIN_ALERT_EMAIL,template:"health-alert",
          subject:"Atenção necessária no Equino Brasil",
          body:`O monitor encontrou ${issues.stuckPayments} pagamento(s) pendente(s) há mais de uma hora, ${issues.failedNotifications} falha(s) de e-mail e ${issues.unresolvedErrors} erro(s) operacional(is) sem resolução.`,
          actionLabel:"Abrir painel administrativo",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
          metadata:issues
        });
      }
    }
    return{statusCode:200,body:JSON.stringify({healthy:total===0,issues})};
  }catch(error){
    console.error("Site health monitor failed",error);
    await logOperational({supabaseUrl,serviceKey,level:"critical",source:"site-health-monitor",message:error.message});
    return{statusCode:500,body:"monitor failed"};
  }
};
