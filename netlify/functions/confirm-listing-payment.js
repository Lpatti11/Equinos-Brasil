const {processPayment,requestJson}=require("./lib/payment-service");
const {logOperational}=require("./lib/operations");

const json=(statusCode,body)=>({
  statusCode,
  headers:{"Content-Type":"application/json","Cache-Control":"no-store"},
  body:JSON.stringify(body)
});

exports.handler=async event=>{
  if(event.httpMethod!=="POST")return json(405,{error:"Método não permitido."});
  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const mercadoPagoToken=process.env.MERCADO_PAGO_ACCESS_TOKEN;
  const authHeader=event.headers.authorization||event.headers.Authorization||"";
  let input={};
  try{input=JSON.parse(event.body||"{}")}catch{return json(400,{error:"Dados inválidos."})}
  if((!input.paymentId&&!input.pendingId)||!supabaseUrl||!serviceKey||!mercadoPagoToken){
    return json(400,{error:"Dados insuficientes para confirmar o pagamento."});
  }

  try{
    const user=await requestJson(`${supabaseUrl}/auth/v1/user`,{headers:{apikey:serviceKey,Authorization:authHeader}});
    let paymentId=input.paymentId;
    if(!paymentId){
      const search=await requestJson(`https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(input.pendingId)}&status=approved&sort=date_created&criteria=desc`,{
        headers:{Authorization:`Bearer ${mercadoPagoToken}`}
      });
      paymentId=search.results?.[0]?.id;
      if(!paymentId)return json(202,{status:"pending"});
    }
    const result=await processPayment({
      supabaseUrl,
      serviceKey,
      mercadoPagoToken,
      paymentId,
      expectedPendingId:input.pendingId||null,
      expectedUserId:user.id
    });
    return json(result.status==="approved"||result.status==="published"?200:202,result);
  }catch(error){
    console.error("Payment confirmation failed",error);
    await logOperational({supabaseUrl,serviceKey,source:"confirm-listing-payment",message:error.message});
    return json(500,{error:"Não foi possível confirmar o pagamento agora. Tente novamente em alguns minutos."});
  }
};
