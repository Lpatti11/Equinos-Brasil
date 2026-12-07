const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body)
});
const {logOperational}=require("./lib/operations");

exports.handler = async event => {
  if (event.httpMethod !== "POST") return json(405, { error: "Método não permitido." });

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const mercadoPagoToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
  const siteUrl = process.env.URL || process.env.DEPLOY_PRIME_URL;
  const authHeader = event.headers.authorization || event.headers.Authorization;

  if (!supabaseUrl || !serviceKey || !mercadoPagoToken || !siteUrl) {
    return json(500, { error: "O pagamento ainda não foi configurado no servidor." });
  }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(supabaseUrl)) {
    return json(500, { error: "A variável SUPABASE_URL está incorreta. Use a Project URL completa do Supabase." });
  }

  let stage = "validando configuração";
  let pending=null;
  try {
    stage = "validando usuário no Supabase";
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: serviceKey, Authorization: authHeader || "" }
    });
    if (!userResponse.ok) {
      const authError = await userResponse.text();
      console.error("Auth validation failed", userResponse.status, authError);
      return json(401, {
        error: userResponse.status === 401
          ? "Sua sessão é inválida ou a chave secreta pertence a outro projeto Supabase. Saia e entre novamente."
          : "Não foi possível validar sua conta. Entre novamente e tente de novo."
      });
    }
    const user = await userResponse.json();
    const accessResponse=await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=blocked_until`,{
      headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}
    });
    if(!accessResponse.ok)throw new Error("Não foi possível validar o acesso da conta.");
    const [access]=await accessResponse.json();
    if(!access)return json(403,{error:"O perfil desta conta não foi encontrado."});
    if(access?.blocked_until&&new Date(access.blocked_until).getTime()>Date.now()){
      return json(403,{error:`Sua conta está bloqueada até ${new Date(access.blocked_until).toLocaleString("pt-BR")}.`});
    }
    let listing={};
    try{listing=JSON.parse(event.body||"{}")}catch{return json(400,{error:"Dados do anúncio inválidos."})}

    const required = ["name", "type", "breed", "price", "age", "color", "city", "state", "image", "description", "saleType", "animalDocument", "healthInformation"];
    if (required.some(field => !listing[field])) return json(400, { error: "Preencha todos os dados do anúncio." });
    if(!["direct","auction"].includes(listing.saleType)||!Number.isFinite(Number(listing.price))||Number(listing.price)<=0||Number(listing.price)>100000000){
      return json(400,{error:"Formato ou valor do anúncio inválido."});
    }
    const textLimits={name:120,type:40,breed:100,age:40,color:80,city:100,state:80,description:5000,animalDocument:500,healthInformation:3000};
    if(Object.entries(textLimits).some(([field,limit])=>String(listing[field]||"").length>limit)){
      return json(400,{error:"Um dos campos do anúncio ultrapassa o limite permitido."});
    }
    if (!Array.isArray(listing.images) || listing.images.length < 1 || listing.images.length > 8) {
      return json(400, { error: "Envie entre 1 e 8 fotos do animal." });
    }
    const imagePrefix=`${supabaseUrl.replace(/\/$/,"")}/storage/v1/object/public/listing-images/${user.id}/`;
    if(listing.image!==listing.images[0]||listing.images.some(image=>typeof image!=="string"||!image.startsWith(imagePrefix))){
      return json(400,{error:"As fotos do anúncio são inválidas ou pertencem a outra conta."});
    }
    if (listing.saleType === "auction" && (!listing.auctionEndsAt || new Date(listing.auctionEndsAt) <= new Date())) {
      return json(400, { error: "Escolha uma data futura para o leilão." });
    }
    if (listing.saleType === "auction" && new Date(listing.auctionEndsAt) > new Date(Date.now() + 31 * 86400000)) {
      return json(400, { error: "O leilão pode durar no máximo 30 dias." });
    }

    stage = "criando publicação pendente no Supabase";
    const limitResponse=await fetch(`${supabaseUrl}/rest/v1/pending_listings?user_id=eq.${user.id}&created_at=gte.${encodeURIComponent(new Date(Date.now()-86400000).toISOString())}&select=id`,{headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}});
    const recent=await limitResponse.json();
    if(Array.isArray(recent)&&recent.length>=10)return json(429,{error:"Limite diário de 10 anúncios atingido."});
    const pendingResponse = await fetch(`${supabaseUrl}/rest/v1/pending_listings`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=representation"
      },
      body: JSON.stringify({ user_id: user.id, listing_data: listing })
    });
    if (!pendingResponse.ok) {
      console.error("Pending listing failed", pendingResponse.status, await pendingResponse.text());
      return json(500, { error: "Não foi possível preparar o anúncio no Supabase. Execute o SQL atualizado novamente." });
    }
    [pending] = await pendingResponse.json();

    stage = "criando checkout no Mercado Pago";
    const preferenceResponse = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${mercadoPagoToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": pending.id
      },
      body: JSON.stringify({
        items: [{ id: "listing-publication", title: "Publicação de anúncio - Equino Brasil", quantity: 1, currency_id: "BRL", unit_price: 10 }],
        payer: { email: user.email },
        external_reference: pending.id,
        notification_url: `${siteUrl}/.netlify/functions/mercadopago-webhook`,
        back_urls: {
          success: `${siteUrl}/?payment=success`,
          pending: `${siteUrl}/?payment=pending`,
          failure: `${siteUrl}/?payment=failure`
        },
        auto_return: "approved",
        statement_descriptor: "EQUINO BRASIL"
      })
    });
    if (!preferenceResponse.ok) {
      console.error("Mercado Pago preference failed", preferenceResponse.status, await preferenceResponse.text());
      return json(502, {
        error: preferenceResponse.status === 401
          ? "O Access Token do Mercado Pago é inválido ou foi revogado."
          : "O Mercado Pago recusou a criação do checkout. Confira as credenciais de produção."
      });
    }
    const preference = await preferenceResponse.json();

    const pendingUpdateResponse=await fetch(`${supabaseUrl}/rest/v1/pending_listings?id=eq.${pending.id}`, {
      method: "PATCH",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ payment_preference_id: preference.id })
    });
    if(!pendingUpdateResponse.ok)throw new Error(await pendingUpdateResponse.text());
    const paymentRecordResponse=await fetch(`${supabaseUrl}/rest/v1/payments`,{
      method:"POST",
      headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"},
      body:JSON.stringify({user_id:user.id,pending_listing_id:pending.id,provider_preference_id:preference.id,amount:10,currency:"BRL",status:"pending"})
    });
    if(!paymentRecordResponse.ok)throw new Error(await paymentRecordResponse.text());
    const paymentEventResponse=await fetch(`${supabaseUrl}/rest/v1/payment_events`,{
      method:"POST",
      headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"},
      body:JSON.stringify({user_id:user.id,pending_listing_id:pending.id,status:"checkout_created",amount:10,currency:"BRL"})
    });
    if(!paymentEventResponse.ok)throw new Error(await paymentEventResponse.text());

    return json(200, { checkoutUrl: preference.init_point });
  } catch (error) {
    console.error(`Checkout failed while ${stage}`, error);
    await logOperational({supabaseUrl,serviceKey,source:"create-listing-checkout",message:error.message,context:{stage,pendingId:pending?.id}});
    if(pending){
      try{
        await fetch(`${supabaseUrl}/rest/v1/pending_listings?id=eq.${pending.id}&status=eq.pending`,{
          method:"PATCH",
          headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"},
          body:JSON.stringify({status:"cancelled"})
        });
      }catch(cleanupError){console.error("Pending checkout cleanup failed",cleanupError)}
    }
    return json(500, {
      error: stage === "validando usuário no Supabase"
        ? "Não foi possível conectar ao Supabase. Confira SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY na Netlify."
        : `Não foi possível iniciar o pagamento durante: ${stage}.`
    });
  }
};
