const crypto=require("crypto");
const {processPayment}=require("./lib/payment-service");
const {logOperational}=require("./lib/operations");

function validSignature(event,paymentId){
  const secret=process.env.MERCADO_PAGO_WEBHOOK_SECRET;
  if(!secret)return false;
  const signature=event.headers["x-signature"]||event.headers["X-Signature"]||"";
  const requestId=event.headers["x-request-id"]||event.headers["X-Request-Id"]||"";
  const parts=Object.fromEntries(signature.split(",").map(item=>item.split("=").map(value=>value.trim())));
  if(!parts.ts||!parts.v1||!requestId)return false;
  const manifest=`id:${String(paymentId).toLowerCase()};request-id:${requestId};ts:${parts.ts};`;
  const expected=crypto.createHmac("sha256",secret).update(manifest).digest("hex");
  return expected.length===parts.v1.length&&crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(parts.v1));
}

exports.handler=async event=>{
  if(event.httpMethod!=="POST")return{statusCode:405,body:"method not allowed"};
  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const mercadoPagoToken=process.env.MERCADO_PAGO_ACCESS_TOKEN;
  let notification={};
  try{notification=JSON.parse(event.body||"{}")}catch{}
  if(notification.type&&notification.type!=="payment")return{statusCode:200,body:"ignored notification type"};
  const paymentId=event.queryStringParameters?.["data.id"]||event.queryStringParameters?.id||notification.data?.id;
  if(!paymentId||!supabaseUrl||!serviceKey||!mercadoPagoToken)return{statusCode:200,body:"ignored"};
  if(!validSignature(event,paymentId))return{statusCode:401,body:"invalid signature"};

  try{
    const result=await processPayment({supabaseUrl,serviceKey,mercadoPagoToken,paymentId});
    return{statusCode:200,body:JSON.stringify(result)};
  }catch(error){
    console.error("Mercado Pago webhook failed",error);
    await logOperational({supabaseUrl,serviceKey,source:"mercadopago-webhook",message:error.message,context:{paymentId}});
    return{statusCode:500,body:"error"};
  }
};
