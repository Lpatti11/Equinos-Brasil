(function () {
  const config = window.EQUINO_CONFIG || {};
  const isConfigured = Boolean(config.supabaseUrl && config.supabaseAnonKey);
  const client = isConfigured && window.supabase
    ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      })
    : null;
  const clean=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const listingSelect="id,seller_id,name,type,breed,age,sex,color,price,sale_type,starting_bid,auction_ends_at,city,state,image_url,image_urls,description,animal_document,health_information,featured,status,created_at";
  const accessBlocked=access=>access?.blocked_until&&new Date(access.blocked_until).getTime()>Date.now();
  async function loadCurrentAccess(){
    const {data,error}=await client.rpc("current_user_access");
    if(error)throw error;
    return data||{};
  }

  async function currentUser() {
    if (!client) return null;
    const { data } = await client.auth.getUser();
    const authUser = data.user;
    if (!authUser) return null;
    const access=await loadCurrentAccess();
    if(!access.role||accessBlocked(access)){await client.auth.signOut();return null}
    return {
      id: authUser.id,
      name: clean(authUser.user_metadata?.name || authUser.email.split("@")[0]),
      email: clean(authUser.email),
      role: access.role || "user",
      verified:Boolean(access.verified)
    };
  }

  async function register(name, email, password) {
    if (!client) return null;
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { data: { name } }
    });
    if (error) throw error;
    return data.user ? { id: data.user.id, name:clean(name), email:clean(email) } : null;
  }

  async function login(email, password) {
    if (!client) return null;
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const access=await loadCurrentAccess();
    if(accessBlocked(access)){
      await client.auth.signOut();
      throw new Error(`Sua conta está bloqueada até ${new Date(access.blocked_until).toLocaleString("pt-BR")}.`);
    }
    if(!access.role){
      await client.auth.signOut();
      throw new Error("O perfil desta conta não foi encontrado. Fale com o suporte.");
    }
    return {
      id: data.user.id,
      name: clean(data.user.user_metadata?.name || email.split("@")[0]),
      email:clean(email),
      role: access.role || "user",
      verified:Boolean(access.verified)
    };
  }

  async function logout() {
    if (client) await client.auth.signOut();
  }

  async function resetPassword(email) {
    const redirectTo=`${location.origin}${location.pathname}?password-recovery=1`;
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
  }

  async function acceptPasswordRecoveryLink() {
    const hash=new URLSearchParams(location.hash.replace(/^#/,""));
    const query=new URLSearchParams(location.search);
    const accessToken=hash.get("access_token");
    const refreshToken=hash.get("refresh_token");
    const code=query.get("code");
    if(accessToken&&refreshToken){
      const {error}=await client.auth.setSession({access_token:accessToken,refresh_token:refreshToken});
      if(error)throw error;
      return true;
    }
    if(code){
      const {error}=await client.auth.exchangeCodeForSession(code);
      if(error)throw error;
      return true;
    }
    return query.get("password-recovery")==="1"&&Boolean((await client.auth.getSession()).data.session);
  }

  async function updatePassword(password) {
    const {error}=await client.auth.updateUser({password});
    if(error)throw error;
    await client.auth.signOut();
  }

  async function trackVisit() {
    if (!client) return;
    const sessionKey = "equino_visit_session";
    if (sessionStorage.getItem(sessionKey)) return;
    sessionStorage.setItem(sessionKey, "1");
    await client.from("page_visits").insert({
      path: location.pathname,
      referrer: document.referrer || null,
      user_agent: navigator.userAgent
    });
  }

  async function loadListings() {
    if (!client) return null;
    const { data, error } = await client
      .from("listings")
      .select(`${listingSelect}, profiles!listings_seller_id_fkey(name, verified), bids(amount, created_at)`)
      .eq("status", "active")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data.map(item => {
      const orderedBids=(item.bids||[]).sort((a,b)=>Number(b.amount)-Number(a.amount));
      return ({
      id: item.id,
      name: item.name,
      type: item.type,
      breed: item.breed,
      age: item.age,
      sex: item.sex,
      color: item.color,
      price: Number(item.price),
      saleType: item.sale_type,
      startingBid: item.starting_bid===null?null:Number(item.starting_bid),
      auctionEndsAt: item.auction_ends_at,
      currentBid: orderedBids.length?Number(orderedBids[0].amount):null,
      bidCount: orderedBids.length,
      city: item.city,
      state: item.state,
      seller: item.profiles?.name || "Anunciante",
      sellerVerified: Boolean(item.profiles?.verified),
      sellerId: item.seller_id,
      featured: item.featured,
      image: item.image_url,
      images: item.image_urls?.length ? item.image_urls : [item.image_url],
      description: item.description,
      status: item.status
    })});
  }

  async function loadMyListings() {
    const current=await currentUser();
    const { data, error }=await client.from("listings").select(listingSelect).eq("seller_id",current.id).order("created_at",{ascending:false});
    if(error)throw error;
    return data.map(item=>({...item,sellerId:item.seller_id,saleType:item.sale_type,startingBid:item.starting_bid,auctionEndsAt:item.auction_ends_at,image:item.image_url,images:item.image_urls}));
  }

  async function updateListing(listingId, changes) {
    const { error }=await client.from("listings").update(changes).eq("id",listingId);
    if(error)throw error;
  }

  async function createListing(input) {
    if (!client) return null;
    const { data, error } = await client.from("listings").insert({
      name: input.name,
      type: input.type,
      breed: input.breed,
      price: Number(input.price),
      sale_type: input.saleType || "direct",
      starting_bid: input.saleType === "auction" ? Number(input.startingBid) : null,
      auction_ends_at: input.saleType === "auction" ? input.auctionEndsAt : null,
      age: input.age,
      sex: input.sex || "Nao informado",
      color: input.color,
      city: input.city,
      state: input.state,
      image_url: input.image,
      image_urls: input.images || [input.image],
      description: input.description
    }).select().single();
    if (error) throw error;
    return data;
  }

  async function createListingCheckout(input) {
    if (!client) throw new Error("Supabase não configurado.");
    const { data: refreshed, error: refreshError }=await client.auth.refreshSession();
    if(refreshError)throw new Error("Sua sessão expirou. Saia da conta e entre novamente.");
    const sessionData=refreshed.session ? refreshed : (await client.auth.getSession()).data;
    const token=sessionData.session?.access_token;
    if(!token)throw new Error("Entre na sua conta para publicar.");
    const response=await fetch("/.netlify/functions/create-listing-checkout",{
      method:"POST",
      headers:{"Content-Type":"application/json","Authorization":`Bearer ${token}`},
      body:JSON.stringify(input)
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Não foi possível iniciar o pagamento.");
    return result.checkoutUrl;
  }

  async function confirmListingPayment(paymentId, pendingId) {
    const { data: refreshed }=await client.auth.refreshSession();
    const sessionData=refreshed.session ? refreshed : (await client.auth.getSession()).data;
    const response=await fetch("/.netlify/functions/confirm-listing-payment",{
      method:"POST",
      headers:{"Content-Type":"application/json","Authorization":`Bearer ${sessionData.session?.access_token||""}`},
      body:JSON.stringify({paymentId,pendingId})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Não foi possível confirmar a publicação.");
    return result.status;
  }

  async function recoverPaidListings() {
    if(!client)return false;
    const { data: pending, error }=await client.from("pending_listings").select("id").eq("status","pending");
    if(error||!pending?.length)return false;
    let published=false;
    for(const item of pending){
      try{if(await confirmListingPayment(null,item.id)==="published")published=true}catch(error){console.error(error)}
    }
    return published;
  }

  async function uploadListingImage(file) {
    if (!client || !file) return null;
    const extension=(file.name.split(".").pop()||"jpg").replace(/[^a-z0-9]/gi,"").toLowerCase();
    const path=`${(await currentUser()).id}/${crypto.randomUUID()}.${extension}`;
    const { error }=await client.storage.from("listing-images").upload(path,file,{
      cacheControl:"3600",
      contentType:file.type,
      upsert:false
    });
    if(error?.message?.toLowerCase().includes("bucket not found")){
      throw new Error("O armazenamento de fotos ainda não foi configurado no Supabase.");
    }
    if(error)throw error;
    return client.storage.from("listing-images").getPublicUrl(path).data.publicUrl;
  }

  async function uploadListingImages(files) {
    const urls=[];
    for(const file of files)urls.push(await uploadListingImage(file));
    return urls;
  }

  async function deleteListing(listingId) {
    if(!client)throw new Error("Supabase não configurado.");
    const { data: listing, error: loadError }=await client.from("listings").select("image_urls").eq("id",listingId).single();
    if(loadError)throw loadError;
    const prefix=`${config.supabaseUrl}/storage/v1/object/public/listing-images/`;
    const paths=(listing.image_urls||[]).filter(url=>url.startsWith(prefix)).map(url=>decodeURIComponent(url.slice(prefix.length)));
    if(paths.length)await client.storage.from("listing-images").remove(paths);
    const { error }=await client.from("listings").delete().eq("id",listingId);
    if(error)throw error;
  }

  async function loadFavorites() {
    const {data,error}=await client.from("favorites").select("listing_id");
    if(error)throw error;
    return data.map(item=>item.listing_id);
  }

  async function setFavorite(listingId, enabled) {
    const query=enabled?client.from("favorites").insert({listing_id:listingId}):client.from("favorites").delete().eq("listing_id",listingId);
    const {error}=await query;
    if(error)throw error;
  }

  async function loadMessages() {
    if(!client)return null;
    const { data, error }=await client
      .from("messages")
      .select("*, listings(name, seller_id), sender:profiles!messages_sender_id_fkey(name), recipient:profiles!messages_recipient_id_fkey(name)")
      .order("created_at",{ascending:true});
    if(error)throw error;
    const paths=data.filter(row=>row.media_url).map(row=>row.media_url);
    if(paths.length){
      const {data:signed}=await client.storage.from("chat-media").createSignedUrls(paths,3600);
      const urls=new Map((signed||[]).map(item=>[item.path,item.signedUrl]));
      data.forEach(row=>{if(row.media_url)row.media_signed_url=urls.get(row.media_url)||null});
    }
    data.forEach(row=>{if(row.listings)row.listings.name=clean(row.listings.name);if(row.sender)row.sender.name=clean(row.sender.name);if(row.recipient)row.recipient.name=clean(row.recipient.name)});
    return data;
  }

  async function sendMessage(listingId, recipientId, body, media=null) {
    if(!client)return null;
    const {data}=await client.auth.getSession();
    const response=await fetch("/.netlify/functions/send-message",{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${data.session?.access_token||""}`},
      body:JSON.stringify({listingId,recipientId,body:body.trim(),media})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Não foi possível enviar a mensagem.");
    return result.message;
  }

  async function uploadChatMedia(file) {
    if(!client||!file)return null;
    const isImage=file.type.startsWith("image/"),isVideo=file.type.startsWith("video/");
    if(!isImage&&!isVideo)throw new Error("Selecione uma foto ou vídeo.");
    const limit=isImage?8*1024*1024:40*1024*1024;
    if(file.size>limit)throw new Error(isImage?"A foto deve ter no máximo 8 MB.":"O vídeo deve ter no máximo 40 MB.");
    const extension=(file.name.split(".").pop()||"bin").replace(/[^a-z0-9]/gi,"").toLowerCase();
    const path=`${(await currentUser()).id}/${crypto.randomUUID()}.${extension}`;
    const { error }=await client.storage.from("chat-media").upload(path,file,{contentType:file.type,cacheControl:"3600"});
    if(error?.message?.toLowerCase().includes("bucket not found"))throw new Error("Execute o SQL atualizado para ativar mídias no chat.");
    if(error)throw error;
    return {path,type:isImage?"image":"video",name:file.name};
  }

  async function markMessagesRead(otherId) {
    const {error}=await client.from("messages").update({read_at:new Date().toISOString()}).eq("sender_id",otherId).is("read_at",null);
    if(error)throw error;
  }

  async function blockUser(blockedId) {
    const {error}=await client.from("user_blocks").upsert({blocked_id:blockedId});
    if(error)throw error;
  }

  async function report({listingId=null,userId=null,reason}) {
    await submitTrustRequest({type:"report",listingId,userId,reason});
  }

  async function loadPayments() {
    const {data,error}=await client.from("payments").select("*").order("created_at",{ascending:false});
    if(error)throw error;
    return data;
  }

  async function loadPaymentEvents() {
    const {data,error}=await client.from("payment_events").select("*").order("created_at",{ascending:false});
    if(error)throw error;
    return data;
  }

  async function requestVerification(documentReference, notes) {
    await submitTrustRequest({type:"verification",documentReference,notes});
  }

  async function submitTrustRequest(payload) {
    const {data}=await client.auth.getSession();
    const response=await fetch("/.netlify/functions/submit-trust-request",{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${data.session?.access_token||""}`},
      body:JSON.stringify(payload)
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Não foi possível enviar a solicitação.");
    return result;
  }

  async function adminUsers(action="list", payload={}) {
    const {data}=await client.auth.getSession();
    const response=await fetch("/.netlify/functions/admin-users",{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${data.session?.access_token||""}`},
      body:JSON.stringify({action,...payload})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Ação administrativa não autorizada.");
    return result;
  }

  async function adminModeration(action="list", payload={}) {
    const {data}=await client.auth.getSession();
    const response=await fetch("/.netlify/functions/admin-moderation",{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${data.session?.access_token||""}`},
      body:JSON.stringify({action,...payload})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Ação de moderação não autorizada.");
    return result;
  }

  async function accountPrivacy(action, payload={}) {
    const {data}=await client.auth.getSession();
    const response=await fetch("/.netlify/functions/account-privacy",{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${data.session?.access_token||""}`},
      body:JSON.stringify({action,...payload})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Não foi possível concluir a solicitação de privacidade.");
    return result;
  }

  async function supportRequest(action="list", payload={}) {
    const {data}=await client.auth.getSession();
    const response=await fetch("/.netlify/functions/submit-support-request",{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${data.session?.access_token||""}`},
      body:JSON.stringify({action,...payload})
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Não foi possível registrar sua solicitação.");
    return result;
  }

  async function reportClientError(source, message, context={}) {
    if(!client)return;
    const {data}=await client.auth.getSession();
    if(!data.session?.access_token)return;
    await fetch("/.netlify/functions/report-client-error",{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${data.session.access_token}`},
      body:JSON.stringify({source,message:String(message||"").slice(0,1000),context})
    }).catch(()=>{});
  }

  function subscribeToMessages(onChange) {
    if(!client)return null;
    return client.channel("user-messages")
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"messages"},onChange)
      .subscribe();
  }

  async function placeBid(listingId, amount) {
    if (!client) return null;
    const { data, error } = await client.rpc("place_auction_bid", {
      target_listing_id: listingId,
      bid_amount: Number(amount)
    });
    if (error) throw error;
    return data;
  }

  function subscribeToAuctions(onChange) {
    if (!client) return null;
    return client
      .channel("live-auctions")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "bids" }, onChange)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "listings" }, onChange)
      .subscribe();
  }

  async function stats() {
    if (!client) return null;
    const { data, error } = await client.rpc("public_site_stats");
    if (error) return null;
    return data;
  }

  window.EquinoData = {
    isConfigured,
    client,
    currentUser,
    register,
    login,
    logout,
    resetPassword,
    acceptPasswordRecoveryLink,
    updatePassword,
    trackVisit,
    loadListings,
    loadMyListings,
    updateListing,
    createListing,
    createListingCheckout,
    confirmListingPayment,
    recoverPaidListings,
    uploadListingImage,
    uploadListingImages,
    deleteListing,
    loadFavorites,
    setFavorite,
    loadMessages,
    sendMessage,
    uploadChatMedia,
    markMessagesRead,
    blockUser,
    report,
    loadPayments,
    loadPaymentEvents,
    requestVerification,
    adminUsers,
    adminModeration,
    accountPrivacy,
    supportRequest,
    reportClientError,
    subscribeToMessages,
    placeBid,
    subscribeToAuctions,
    stats
  };
})();
