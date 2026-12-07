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
  const authorization=event.headers.authorization||event.headers.Authorization||"";
  if(!supabaseUrl||!serviceKey)return json(500,{error:"Serviço não configurado."});

  const serviceHeaders={apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"};
  const rest=async path=>{
    const response=await fetch(`${supabaseUrl}/rest/v1/${path}`,{headers:serviceHeaders});
    const text=await response.text();
    if(!response.ok)throw new Error(text||`Supabase respondeu ${response.status}.`);
    return text?JSON.parse(text):[];
  };
  let userId=null;

  try{
    const userResponse=await fetch(`${supabaseUrl}/auth/v1/user`,{headers:{apikey:serviceKey,Authorization:authorization}});
    if(!userResponse.ok)return json(401,{error:"Entre novamente para continuar."});
    const user=await userResponse.json();
    userId=user.id;
    let input={};
    try{input=JSON.parse(event.body||"{}")}catch{return json(400,{error:"Dados inválidos."})}

    const [profile]=await rest(`profiles?id=eq.${encodeURIComponent(user.id)}&select=id,name,role,verified,blocked_until,created_at`);
    if(!profile)return json(404,{error:"Perfil não encontrado."});

    if(input.action==="export"){
      const [
        listings,bids,messages,favorites,blocks,reports,payments,paymentEvents,verifications,supportRequests
      ]=await Promise.all([
        rest(`listings?seller_id=eq.${encodeURIComponent(user.id)}&select=*&order=created_at.desc`),
        rest(`bids?bidder_id=eq.${encodeURIComponent(user.id)}&select=id,listing_id,amount,created_at&order=created_at.desc`),
        rest(`messages?or=(sender_id.eq.${encodeURIComponent(user.id)},recipient_id.eq.${encodeURIComponent(user.id)})&select=id,listing_id,sender_id,recipient_id,body,media_url,media_type,media_name,read_at,created_at&order=created_at.asc`),
        rest(`favorites?user_id=eq.${encodeURIComponent(user.id)}&select=listing_id,created_at&order=created_at.desc`),
        rest(`user_blocks?blocker_id=eq.${encodeURIComponent(user.id)}&select=blocked_id,created_at&order=created_at.desc`),
        rest(`reports?reporter_id=eq.${encodeURIComponent(user.id)}&select=id,reported_user_id,listing_id,reason,status,created_at,reviewed_at,resolution_notes&order=created_at.desc`),
        rest(`payments?user_id=eq.${encodeURIComponent(user.id)}&select=id,pending_listing_id,provider_payment_id,amount,currency,status,status_detail,receipt_url,refund_status,approved_at,created_at,updated_at&order=created_at.desc`),
        rest(`payment_events?user_id=eq.${encodeURIComponent(user.id)}&select=id,pending_listing_id,provider_payment_id,status,status_detail,amount,currency,created_at&order=created_at.desc`),
        rest(`verification_requests?user_id=eq.${encodeURIComponent(user.id)}&select=id,document_reference,notes,status,created_at,reviewed_at,review_notes&order=created_at.desc`),
        rest(`support_requests?user_id=eq.${encodeURIComponent(user.id)}&select=id,payment_id,type,subject,message,status,resolution_notes,created_at,updated_at&order=created_at.desc`)
      ]);
      return json(200,{export:{
        generatedAt:new Date().toISOString(),
        account:{id:user.id,email:user.email,createdAt:user.created_at,lastSignInAt:user.last_sign_in_at,profile},
        listings,bids,messages,favorites,blockedUsers:blocks,reports,payments,paymentEvents,verificationRequests:verifications,supportRequests
      }});
    }

    if(input.action==="delete"){
      if(input.confirmation!=="EXCLUIR")return json(400,{error:"Digite EXCLUIR para confirmar."});
      if(profile.role==="admin")return json(400,{error:"A conta administradora principal não pode ser excluída por esta opção."});
      const [pendingListings,pendingPayments]=await Promise.all([
        rest(`pending_listings?user_id=eq.${encodeURIComponent(user.id)}&status=eq.pending&select=id&limit=1`),
        rest(`payments?user_id=eq.${encodeURIComponent(user.id)}&status=in.(pending,in_process,authorized)&select=id&limit=1`)
      ]);
      if(pendingListings.length||pendingPayments.length)return json(409,{error:"Há um pagamento pendente. Aguarde a confirmação ou cancelamento antes de excluir a conta."});

      for(const bucket of ["listing-images","chat-media"]){
        let finished=false;
        for(let batch=0;batch<100;batch++){
          const listResponse=await fetch(`${supabaseUrl}/storage/v1/object/list/${bucket}`,{
            method:"POST",headers:serviceHeaders,
            body:JSON.stringify({prefix:`${user.id}/`,limit:1000,offset:0,sortBy:{column:"name",order:"asc"}})
          });
          if(!listResponse.ok)throw new Error(`Não foi possível listar arquivos de ${bucket}.`);
          const paths=(await listResponse.json()).filter(item=>item.name).map(item=>`${user.id}/${item.name}`);
          if(!paths.length){finished=true;break}
          for(let index=0;index<paths.length;index+=100){
            const deleteResponse=await fetch(`${supabaseUrl}/storage/v1/object/${bucket}`,{
              method:"DELETE",headers:serviceHeaders,body:JSON.stringify({prefixes:paths.slice(index,index+100)})
            });
            if(!deleteResponse.ok)throw new Error(`Não foi possível remover arquivos de ${bucket}.`);
          }
        }
        if(!finished)throw new Error(`A conta possui arquivos demais no bucket ${bucket} para exclusão automática.`);
      }

      const deleteResponse=await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(user.id)}`,{
        method:"DELETE",headers:serviceHeaders
      });
      if(!deleteResponse.ok)throw new Error(await deleteResponse.text());
      await logOperational({supabaseUrl,serviceKey,level:"info",source:"account-deletion",message:"Uma conta de usuário foi excluída pelo titular."});
      return json(200,{deleted:true});
    }

    return json(400,{error:"Ação inválida."});
  }catch(error){
    console.error("Account privacy failed",error);
    await logOperational({supabaseUrl,serviceKey,source:"account-privacy",message:error.message,userId});
    return json(500,{error:"Não foi possível concluir a solicitação de privacidade agora."});
  }
};
