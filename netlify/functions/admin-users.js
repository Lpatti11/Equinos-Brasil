const json=(statusCode,body)=>({statusCode,headers:{"Content-Type":"application/json","Cache-Control":"no-store"},body:JSON.stringify(body)});
const {logOperational}=require("./lib/operations");

exports.handler=async event=>{
  if(event.httpMethod!=="POST")return json(405,{error:"Método não permitido."});
  const supabaseUrl=process.env.SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const authorization=event.headers.authorization||event.headers.Authorization||"";
  if(!supabaseUrl||!serviceKey)return json(500,{error:"Supabase não configurado no servidor."});

  try{
    const userResponse=await fetch(`${supabaseUrl}/auth/v1/user`,{headers:{apikey:serviceKey,Authorization:authorization}});
    if(!userResponse.ok)return json(401,{error:"Entre novamente."});
    const current=await userResponse.json();
    const profileResponse=await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${current.id}&select=role`,{headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}});
    const [profile]=await profileResponse.json();
    if(profile?.role!=="admin")return json(403,{error:"Acesso permitido somente para administradores."});
    const audit=async(action,targetId,details={})=>{
      try{
        await fetch(`${supabaseUrl}/rest/v1/admin_audit_logs`,{
          method:"POST",
          headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"},
          body:JSON.stringify({admin_id:current.id,action,target_type:"user",target_id:targetId,details})
        });
      }catch(error){console.error("Admin audit failed",error)}
    };
    const deleteUserStorage=async userId=>{
      const headers={apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"};
      for(const bucket of ["listing-images","chat-media"]){
        let finished=false;
        for(let batch=0;batch<100;batch++){
          const listResponse=await fetch(`${supabaseUrl}/storage/v1/object/list/${bucket}`,{
            method:"POST",headers,body:JSON.stringify({prefix:`${userId}/`,limit:1000,offset:0,sortBy:{column:"name",order:"asc"}})
          });
          if(!listResponse.ok)throw new Error(`Não foi possível listar arquivos de ${bucket}.`);
          const paths=(await listResponse.json()).filter(item=>item.name).map(item=>`${userId}/${item.name}`);
          if(!paths.length){finished=true;break}
          for(let index=0;index<paths.length;index+=100){
            const response=await fetch(`${supabaseUrl}/storage/v1/object/${bucket}`,{
              method:"DELETE",headers,body:JSON.stringify({prefixes:paths.slice(index,index+100)})
            });
            if(!response.ok)throw new Error(`Não foi possível remover arquivos de ${bucket}.`);
          }
        }
        if(!finished)throw new Error(`A conta possui arquivos demais no bucket ${bucket}.`);
      }
    };

    const {action,name,email,password,userId}=JSON.parse(event.body||"{}");
    if(action==="list"){
      const [response,profilesResponse]=await Promise.all([
        fetch(`${supabaseUrl}/auth/v1/admin/users?per_page=1000`,{headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}}),
        fetch(`${supabaseUrl}/rest/v1/profiles?select=id,role`,{headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}})
      ]);
      if(!response.ok)throw new Error(await response.text());
      if(!profilesResponse.ok)throw new Error(await profilesResponse.text());
      const result=await response.json();
      const roles=new Map((await profilesResponse.json()).map(item=>[item.id,item.role]));
      return json(200,{users:(result.users||[]).map(user=>({id:user.id,email:user.email,name:user.user_metadata?.name||"",createdAt:user.created_at,lastSignInAt:user.last_sign_in_at,isAdmin:roles.get(user.id)==="admin",isCurrent:user.id===current.id}))});
    }

    if(action==="create"){
      if(!name||!email||!password||password.length<8)return json(400,{error:"Informe nome, e-mail e senha de pelo menos 8 caracteres."});
      const response=await fetch(`${supabaseUrl}/auth/v1/admin/users`,{
        method:"POST",
        headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`,"Content-Type":"application/json"},
        body:JSON.stringify({email,password,email_confirm:true,user_metadata:{name}})
      });
      if(!response.ok)throw new Error(await response.text());
      const created=await response.json();
      await audit("create-user",created.id,{name});
      return json(201,{user:created});
    }

    if(action==="delete"){
      if(!userId)return json(400,{error:"Usuário não informado."});
      if(userId===current.id)return json(400,{error:"Você não pode excluir sua própria conta administrativa."});
      const targetProfileResponse=await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=role`,{headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}});
      const [targetProfile]=targetProfileResponse.ok?await targetProfileResponse.json():[];
      if(targetProfile?.role==="admin")return json(400,{error:"Contas administrativas não podem ser excluídas por este painel."});
      await deleteUserStorage(userId);
      const response=await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,{
        method:"DELETE",
        headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}
      });
      if(!response.ok)throw new Error(await response.text());
      await audit("delete-user",userId);
      return json(200,{deleted:true});
    }
    return json(400,{error:"Ação inválida."});
  }catch(error){
    console.error(error);
    await logOperational({supabaseUrl,serviceKey,source:"admin-users",message:error.message});
    return json(500,{error:"Não foi possível concluir a ação administrativa."});
  }
};
