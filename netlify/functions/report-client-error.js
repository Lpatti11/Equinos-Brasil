const {logOperational,cleanText,safeContext}=require("./lib/operations");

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
  if(!supabaseUrl||!serviceKey)return json(503,{logged:false});
  try{
    const userResponse=await fetch(`${supabaseUrl}/auth/v1/user`,{headers:{apikey:serviceKey,Authorization:authorization}});
    if(!userResponse.ok)return json(401,{logged:false});
    const user=await userResponse.json();
    let input={};
    try{input=JSON.parse(event.body||"{}")}catch{return json(400,{logged:false})}
    const message=cleanText(input.message,1000);
    if(!message)return json(400,{logged:false});
    const recentResponse=await fetch(`${supabaseUrl}/rest/v1/operational_logs?user_id=eq.${encodeURIComponent(user.id)}&source=like.frontend:%25&created_at=gte.${encodeURIComponent(new Date(Date.now()-3600000).toISOString())}&select=id&limit=20`,{
      headers:{apikey:serviceKey,Authorization:`Bearer ${serviceKey}`}
    });
    const recent=recentResponse.ok?await recentResponse.json():[];
    if(recent.length>=20)return json(202,{logged:false,limited:true});
    await logOperational({
      supabaseUrl,serviceKey,level:"error",source:`frontend:${cleanText(input.source||"browser",100)}`,
      message,userId:user.id,context:safeContext(input.context)
    });
    return json(202,{logged:true});
  }catch{
    return json(202,{logged:false});
  }
};
