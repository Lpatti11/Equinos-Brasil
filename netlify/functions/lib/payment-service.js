const PUBLICATION_PRICE=10;
const PUBLICATION_CURRENCY="BRL";
const UUID_PATTERN=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const {sendNotification,logOperational}=require("./operations");

async function requestJson(url,options={}){
  const response=await fetch(url,options);
  const text=await response.text();
  let body=null;
  try{body=text?JSON.parse(text):null}catch{body=text}
  if(!response.ok)throw new Error(typeof body==="string"?body:JSON.stringify(body));
  return body;
}

const supabaseHeaders=serviceKey=>({
  apikey:serviceKey,
  Authorization:`Bearer ${serviceKey}`,
  "Content-Type":"application/json"
});

async function loadPending(supabaseUrl,serviceKey,pendingId){
  const rows=await requestJson(`${supabaseUrl}/rest/v1/pending_listings?id=eq.${encodeURIComponent(pendingId)}&select=*`,{
    headers:supabaseHeaders(serviceKey)
  });
  return rows?.[0]||null;
}

async function recordPaymentStatus({supabaseUrl,serviceKey,pending,payment}){
  const reversed=["refunded","charged_back","cancelled"].includes(payment.status);
  await requestJson(`${supabaseUrl}/rest/v1/payments?on_conflict=pending_listing_id`,{
    method:"POST",
    headers:{...supabaseHeaders(serviceKey),Prefer:"resolution=merge-duplicates"},
    body:JSON.stringify({
      user_id:pending.user_id,
      pending_listing_id:pending.id,
      provider_payment_id:String(payment.id),
      amount:Number(payment.transaction_amount),
      currency:payment.currency_id,
      status:payment.status,
      status_detail:payment.status_detail||null,
      receipt_url:payment.transaction_details?.external_resource_url||null,
      refund_status:reversed?payment.status:"not_requested",
      approved_at:payment.date_approved||null,
      updated_at:new Date().toISOString()
    })
  });
  await requestJson(`${supabaseUrl}/rest/v1/payment_events`,{
    method:"POST",
    headers:supabaseHeaders(serviceKey),
    body:JSON.stringify({
      user_id:pending.user_id,
      pending_listing_id:pending.id,
      provider_payment_id:String(payment.id),
      status:payment.status,
      status_detail:payment.status_detail||null,
      amount:Number(payment.transaction_amount),
      currency:payment.currency_id
    })
  });
  if(reversed){
    await requestJson(`${supabaseUrl}/rest/v1/listings?payment_id=eq.${encodeURIComponent(String(payment.id))}`,{
      method:"PATCH",
      headers:supabaseHeaders(serviceKey),
      body:JSON.stringify({status:"paused"})
    });
    try{
      await sendNotification({
        supabaseUrl,serviceKey,eventKey:`payment-reversed:${payment.id}:${payment.status}`,userId:pending.user_id,template:"payment-reversed",
        subject:"Atualização importante sobre seu pagamento",
        body:"O pagamento da publicação foi cancelado, estornado ou contestado. Por segurança, o anúncio foi pausado. Consulte seu histórico de pagamentos.",
        actionLabel:"Ver pagamentos",actionUrl:process.env.URL||process.env.DEPLOY_PRIME_URL,
        metadata:{paymentId:String(payment.id),status:payment.status}
      });
    }catch(error){
      await logOperational({supabaseUrl,serviceKey,source:"payment-reversal-notification",message:error.message,userId:pending.user_id,context:{paymentId:String(payment.id)}});
    }
  }
}

async function processPayment({supabaseUrl,serviceKey,mercadoPagoToken,paymentId,expectedPendingId=null,expectedUserId=null}){
  const payment=await requestJson(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,{
    headers:{Authorization:`Bearer ${mercadoPagoToken}`}
  });
  const pendingId=String(payment.external_reference||"");
  if(!UUID_PATTERN.test(pendingId))throw new Error("Pagamento sem referência válida.");
  if(expectedPendingId&&pendingId!==String(expectedPendingId))throw new Error("Pagamento não corresponde à publicação informada.");
  if(Number(payment.transaction_amount)!==PUBLICATION_PRICE||payment.currency_id!==PUBLICATION_CURRENCY){
    throw new Error("Valor ou moeda do pagamento não corresponde à taxa de publicação.");
  }

  const pending=await loadPending(supabaseUrl,serviceKey,pendingId);
  if(!pending)throw new Error("Publicação pendente não encontrada.");
  if(expectedUserId&&pending.user_id!==expectedUserId)throw new Error("Pagamento pertence a outra conta.");
  if(pending.payment_preference_id&&payment.preference_id&&pending.payment_preference_id!==payment.preference_id){
    throw new Error("Pagamento não corresponde ao checkout criado para esta publicação.");
  }

  if(payment.status!=="approved"){
    await recordPaymentStatus({supabaseUrl,serviceKey,pending,payment});
    return {status:payment.status};
  }

  const result=await requestJson(`${supabaseUrl}/rest/v1/rpc/process_listing_payment`,{
    method:"POST",
    headers:supabaseHeaders(serviceKey),
    body:JSON.stringify({
      target_pending_id:pending.id,
      provider_id:String(payment.id),
      paid_amount:Number(payment.transaction_amount),
      paid_currency:payment.currency_id,
      provider_status:payment.status,
      provider_status_detail:payment.status_detail||null,
      provider_receipt_url:payment.transaction_details?.external_resource_url||null,
      provider_approved_at:payment.date_approved||new Date().toISOString()
    })
  });
  if(result?.status==="published"){
    try{
      const siteUrl=process.env.URL||process.env.DEPLOY_PRIME_URL;
      await sendNotification({
        supabaseUrl,serviceKey,eventKey:`listing-published:${pending.id}`,userId:pending.user_id,template:"listing-published",
        subject:"Seu anúncio foi publicado",
        body:`O pagamento foi aprovado e o anúncio de ${pending.listing_data?.name||"seu equino"} já está visível no Equino Brasil.`,
        actionLabel:"Ver meu anúncio",actionUrl:siteUrl?`${siteUrl}/?listing=${result.listing_id}`:null,
        metadata:{pendingId:pending.id,listingId:result.listing_id,paymentId:String(payment.id)}
      });
    }catch(error){
      await logOperational({supabaseUrl,serviceKey,source:"payment-publication-notification",message:error.message,userId:pending.user_id,context:{pendingId:pending.id}});
    }
  }
  return result;
}

module.exports={processPayment,requestJson,PUBLICATION_PRICE,PUBLICATION_CURRENCY};
