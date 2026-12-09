const {processPayment,requestJson}=require("./lib/payment-service");
const {logOperational}=require("./lib/operations");

exports.handler=async()=>{
  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const mercadoPagoToken=process.env.MERCADO_PAGO_ACCESS_TOKEN;
  if(!supabaseUrl||!serviceKey||!mercadoPagoToken)return{statusCode:500,body:"Payment recovery is not configured"};

  try{
    const pending=await requestJson(`${supabaseUrl}/rest/v1/pending_listings?status=eq.pending&select=id,user_id&order=created_at.asc&limit=100`,{
      headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}
    });
    let published=0;
    for(const item of pending||[]){
      try{
        const search=await requestJson(`https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(item.id)}&status=approved&sort=date_created&criteria=desc`,{
          headers:{Authorization:`Bearer ${mercadoPagoToken}`}
        });
        const paymentId=search.results?.[0]?.id;
        if(!paymentId)continue;
        const result=await processPayment({
          supabaseUrl,
          serviceKey,
          mercadoPagoToken,
          paymentId,
          expectedPendingId:item.id,
          expectedUserId:item.user_id
        });
        if(result.status==="published")published++;
      }catch(error){
        console.error(`Recovery failed for pending listing ${item.id}`,error);
        await logOperational({supabaseUrl,serviceKey,source:"recover-pending-payment-item",message:error.message,userId:item.user_id,context:{pendingId:item.id}});
      }
    }
    return{statusCode:200,body:JSON.stringify({checked:pending?.length||0,published})};
  }catch(error){
    console.error("Scheduled payment recovery failed",error);
    await logOperational({supabaseUrl,serviceKey,source:"recover-pending-payments",message:error.message,level:"critical"});
    return{statusCode:500,body:"recovery failed"};
  }
};
