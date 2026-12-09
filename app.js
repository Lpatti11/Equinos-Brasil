const seedListings = [];

const categories=[["Cavalo","🐎"],["Égua","♞"],["Potro","♘"],["Mula","◇"],["Pônei","♟"],["Outros","＋"]];
const store={
  get:(key,fallback)=>JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback)),
  set:(key,value)=>localStorage.setItem(key,JSON.stringify(value))
};
let listings=[];
let favorites=store.get("equino_favorites",[]);
let user=null;
let conversations=[];
let activeFilter="Todos", query="", locationQuery="",saleTypeQuery="",priceQuery=0;
let loginAttempts=[];
const $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s);
const esc=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const safeHttpUrl=value=>{
  const raw=String(value||"");
  if(/[\s"'()<>\\]/.test(raw))return"";
  try{const url=new URL(raw);return url.protocol==="https:"?url.href:""}catch{return""}
};
const safeMediaUrl=value=>{
  const raw=String(value||"");
  if(raw.startsWith("blob:"))return raw;
  if(/^data:image\/(?:jpeg|png|webp);base64,/i.test(raw))return raw;
  return safeHttpUrl(raw);
};
const setBackground=(element,url)=>{const safe=safeMediaUrl(url);element.style.backgroundImage=safe?`url(${JSON.stringify(safe)})`:""};
const paintListingBackgrounds=(root=document)=>{
  root.querySelectorAll(".card[data-id] .card-image,[data-listing-image-id]").forEach(element=>{
    const id=element.dataset.listingImageId||element.closest(".card")?.dataset.id;
    const item=listings.find(listing=>String(listing.id)===id);
    setBackground(element,item?.image);
  });
};
const safeFragment=html=>{
  const template=document.createElement("template");
  template.innerHTML=String(html||"");
  template.content.querySelectorAll("script,iframe,object,embed,base,meta,link").forEach(element=>element.remove());
  template.content.querySelectorAll("*").forEach(element=>[...element.attributes].forEach(attribute=>{
    const name=attribute.name.toLowerCase(),value=attribute.value.trim();
    if(name.startsWith("on")||name==="style"){
      element.removeAttribute(attribute.name);
      return;
    }
    if(["href","src","poster"].includes(name)&&value){
      const safe=safeHttpUrl(value);
      if(safe)element.setAttribute(attribute.name,safe);
      else element.removeAttribute(attribute.name);
    }
  }));
  return template.content;
};
const setSafeHtml=(element,html)=>element.replaceChildren(safeFragment(html).cloneNode(true));
const secureListings=items=>(items||[]).map(item=>({...item,name:esc(item.name),type:esc(item.type),breed:esc(item.breed),age:esc(item.age),sex:esc(item.sex),color:esc(item.color),city:esc(item.city),state:esc(item.state),seller:esc(item.seller),description:esc(item.description),image:safeMediaUrl(item.image),images:(item.images||[]).map(safeMediaUrl).filter(Boolean)}));
const money=n=>n.toLocaleString("pt-BR",{style:"currency",currency:"BRL",maximumFractionDigits:0});
const auctionActive=x=>x.saleType==="auction"&&new Date(x.auctionEndsAt).getTime()>Date.now();
const auctionValue=x=>Number(x.currentBid||x.startingBid||x.price);
function loadUserConversations(){
  conversations=[];
  updateHeader();
}
function saveUserConversations(){
  return;
}
function buildRemoteConversations(rows){
  if(!user)return[];
  const grouped=new Map();
  rows.forEach(row=>{
    const otherId=row.sender_id===user.id?row.recipient_id:row.sender_id;
    const otherName=esc(row.sender_id===user.id?row.recipient?.name:row.sender?.name);
    const key=`${row.listing_id}:${otherId}`;
    if(!grouped.has(key))grouped.set(key,{key,listingId:Number(row.listing_id),otherId:String(otherId),name:otherName||"Usuário",animal:esc(row.listings?.name||"Equino"),messages:[]});
    grouped.get(key).messages.push({mine:row.sender_id===user.id,text:String(row.body||""),mediaUrl:safeHttpUrl(row.media_signed_url),mediaType:row.media_type,mediaName:esc(row.media_name),createdAt:row.created_at,readAt:row.read_at});
  });
  return [...grouped.values()];
}
async function syncRemoteMessages(){
  if(!window.EquinoData?.isConfigured||!user)return;
  conversations=buildRemoteConversations(await EquinoData.loadMessages());
  updateHeader();
}
function auctionTimeLeft(x){
  const remaining=new Date(x.auctionEndsAt).getTime()-Date.now();
  if(remaining<=0)return"Leilão encerrado";
  const days=Math.floor(remaining/86400000),hours=Math.floor(remaining%86400000/3600000),minutes=Math.floor(remaining%3600000/60000),seconds=Math.floor(remaining%60000/1000);
  return days?`${days}d ${hours}h ${minutes}min`:`${hours}h ${minutes}min ${seconds}s`;
}

function init(){
  if("scrollRestoration" in history)history.scrollRestoration="manual";
  window.addEventListener("load",()=>window.scrollTo(0,0),{once:true});
  localStorage.removeItem("equino_messages");
  localStorage.removeItem("equino_user");
  Object.keys(localStorage).filter(key=>key.startsWith("equino_messages_")||(key.startsWith("sb-")&&key.endsWith("-auth-token"))).forEach(key=>localStorage.removeItem(key));
  $("#categoryGrid").innerHTML=categories.map(c=>`<button class="category" data-category="${c[0]}"><span class="category-icon">${c[1]}</span><strong>${c[0]}</strong><small data-category-count="${c[0]}">0 anúncios</small></button>`).join("");
  renderListings(); updateHeader();
  $("#heroSearch").addEventListener("submit",e=>{e.preventDefault();query=$("#searchInput").value.toLowerCase();locationQuery=$("#locationInput").value;renderListings();$("#catalogo").scrollIntoView()});
  $("#filters").addEventListener("click",e=>{if(!e.target.dataset.filter)return;activeFilter=e.target.dataset.filter;$$(".filter").forEach(x=>x.classList.toggle("active",x===e.target));renderListings()});
  $("#saleTypeFilter").onchange=event=>{saleTypeQuery=event.target.value;renderListings()};
  $("#priceFilter").onchange=event=>{priceQuery=Number(event.target.value);renderListings()};
  $("#categoryGrid").addEventListener("click",e=>{const b=e.target.closest(".category");if(!b)return;activeFilter=b.dataset.category==="Outros"?"Todos":b.dataset.category;renderListings();$("#catalogo").scrollIntoView()});
  $("#listingGrid").addEventListener("click",e=>{const fav=e.target.closest(".favorite");if(fav){e.stopPropagation();toggleFavorite(+fav.dataset.id);return}const card=e.target.closest(".card");if(card)showDetail(+card.dataset.id)});
  $("#announceBtn").onclick=()=>requireLogin(showAnnounce);
  $("#createListingBtn").onclick=()=>requireLogin(()=>showAnnounce("direct"));
  $("#createAuctionBtn").onclick=()=>requireLogin(()=>showAnnounce("auction"));
  $("#loginBtn").onclick=()=>user?showProfile():showAuth();
  $("#favoritesBtn").onclick=()=>showFavorites();
  $("#messagesBtn").onclick=()=>requireLogin(showMessages);
  $("#showAllBtn").onclick=()=>{activeFilter="Todos";query="";locationQuery="";renderListings()};
  $("#modalClose").onclick=closeModal;$("#modalBackdrop").onclick=e=>{if(e.target===e.currentTarget)closeModal()};
  setInterval(()=>$$("[data-auction-countdown]").forEach(el=>{
    const item=listings.find(x=>String(x.id)===el.dataset.auctionCountdown);
    if(!item)return;
    el.textContent=auctionTimeLeft(item);
    if(!auctionActive(item)&&!item.auctionExpiryHandled){
      item.auctionExpiryHandled=true;
      renderListings();
      if($("#bidForm"))showDetail(item.id);
    }
  }),1000);
}
function updateCategoryCounts(){
  const known=categories.slice(0,-1).map(category=>category[0]);
  categories.forEach(([name])=>{
    const count=name==="Outros"?listings.filter(item=>!known.includes(item.type)).length:listings.filter(item=>item.type===name||item.type===name+"s").length;
    const label=$(`[data-category-count="${name}"]`);
    if(label)label.textContent=`${count} ${count===1?"anúncio":"anúncios"}`;
  });
}
function filtered(){return listings.filter(x=>(activeFilter==="Todos"||x.type===activeFilter||x.type===activeFilter+"s")&&(!query||`${x.name} ${x.breed} ${x.type}`.toLowerCase().includes(query))&&(!locationQuery||x.state===locationQuery)&&(!saleTypeQuery||x.saleType===saleTypeQuery)&&(!priceQuery||auctionValue(x)<=priceQuery))}
function renderListings(custom){
  updateCategoryCounts();
  const data=custom||filtered();$("#emptyState").classList.toggle("hidden",data.length>0);
  setSafeHtml($("#listingGrid"),data.map(x=>`<article class="card" data-id="${x.id}"><div class="card-image"><span class="tag ${x.saleType==="auction"?"auction-tag":""}">${x.saleType==="auction"?(auctionActive(x)?"Leilão ao vivo":"Leilão encerrado"):(x.featured?"Destaque":x.type)}</span><button class="favorite ${favorites.includes(x.id)?"saved":""}" data-id="${x.id}">${favorites.includes(x.id)?"♥":"♡"}</button></div><div class="card-body"><span class="card-meta">${x.type} · ${x.breed}</span><h3>${x.name}</h3><p>${x.age} · ${x.sex} · ${x.color}</p>${x.saleType==="auction"?`<div class="auction-card-info"><small>${x.currentBid?"Lance atual":"Lance inicial"}</small><strong>${money(auctionValue(x))}</strong><span data-auction-countdown="${x.id}">${auctionTimeLeft(x)}</span></div>`:`<div class="card-footer"><span class="price">${money(x.price)}</span><span class="location">${x.city}, ${x.state}</span></div>`}</div></article>`).join(""));
  paintListingBackgrounds($("#listingGrid"));
}
async function toggleFavorite(id){const enabled=!favorites.includes(id);favorites=enabled?[...favorites,id]:favorites.filter(x=>x!==id);if(user&&window.EquinoData?.isConfigured)await EquinoData.setFavorite(id,enabled);else store.set("equino_favorites",favorites);updateHeader();renderListings();toast(enabled?"Adicionado aos favoritos":"Removido dos favoritos")}
function updateHeader(){const unread=conversations.reduce((total,c)=>total+c.messages.filter(m=>!m.mine&&!m.readAt).length,0);$("#favoritesCount").textContent=favorites.length;$("#messagesCount").textContent=unread;$("#loginBtn").textContent=user?user.name.trim()[0].toUpperCase():"Entrar";$("#loginBtn").classList.toggle("profile-button",Boolean(user));$("#loginBtn").title=user?`Perfil de ${user.name}`:"Entrar"}
function openModal(html,small=false){$("#modalContent").replaceChildren(safeFragment(html).cloneNode(true));$("#modal").classList.toggle("small",small);$("#modalBackdrop").classList.remove("hidden");document.body.style.overflow="hidden"}
function closeModal(){$("#modalBackdrop").classList.add("hidden");document.body.style.overflow=""}
function toast(msg){$("#toast").textContent=msg;$("#toast").classList.add("show");setTimeout(()=>$("#toast").classList.remove("show"),2500)}
function requireLogin(cb){if(!user){showAuth("Entre para continuar");return}cb()}
function showDetail(id){
  const x=listings.find(v=>v.id===id);
  const auction=x.saleType==="auction";
  const images=x.images?.length?x.images:[x.image];
  openModal(`<div class="detail"><div class="detail-gallery"><div class="detail-image" id="detailMainImage"></div>${images.length>1?`<div class="detail-thumbs">${images.map((image,index)=>`<button class="${index===0?"active":""}" data-image-index="${index}"></button>`).join("")}</div>`:""}</div><div class="detail-info"><span class="eyebrow dark">${x.type} · ${x.breed}</span><h2>${x.name}</h2><p>${x.description}</p>${auction?`<div class="auction-panel ${auctionActive(x)?"":"ended"}" data-auction-detail="${x.id}"><span>${auctionActive(x)?"Leilão ao vivo":"Leilão encerrado"}</span><small>${x.currentBid?"Lance atual":"Valor inicial"}</small><strong>${money(auctionValue(x))}</strong><p data-auction-countdown="${x.id}">${auctionTimeLeft(x)}</p><small>${x.bidCount||0} lance(s) · termina em ${new Date(x.auctionEndsAt).toLocaleString("pt-BR")}</small>${auctionActive(x)?`<form id="bidForm"><input name="amount" type="number" min="${auctionValue(x)+1}" step="1" required placeholder="Lance mínimo: ${money(auctionValue(x)+1)}"><button class="button button-accent">Dar lance</button><div class="form-message" id="bidMessage"></div></form>`:""}</div>`:`<div class="detail-price">${money(x.price)}</div>`}<div class="spec-grid"><div class="spec"><small>Idade</small><strong>${x.age}</strong></div><div class="spec"><small>Sexo</small><strong>${x.sex}</strong></div><div class="spec"><small>Pelagem</small><strong>${x.color}</strong></div><div class="spec"><small>Localização</small><strong>${x.city}</strong></div></div><div class="seller-box"><span class="avatar">${x.seller[0]}</span><div><strong>${x.seller}</strong><p>${x.sellerVerified?"Criador ou haras verificado":"Conta ainda não verificada"}</p></div></div><div class="detail-actions"><button class="button button-accent" id="contactSeller">Conversar com anunciante</button><button class="favorite ${favorites.includes(x.id)?"saved":""}" id="detailFav">${favorites.includes(x.id)?"♥":"♡"}</button></div></div></div>`);
  setBackground($("#detailMainImage"),images[0]);
  $$(".detail-thumbs button").forEach(button=>setBackground(button,images[Number(button.dataset.imageIndex)]));
  $("#contactSeller").onclick=()=>requireLogin(()=>startConversation(x));
  const shareButton=document.createElement("button");shareButton.className="button button-ghost";shareButton.textContent="Compartilhar";
  shareButton.onclick=async()=>{await navigator.clipboard.writeText(`${location.origin}${location.pathname}?listing=${x.id}`);toast("Link do anúncio copiado")};
  const reportButton=document.createElement("button");reportButton.className="button button-ghost danger";reportButton.textContent="Denunciar";
  reportButton.onclick=()=>requireLogin(()=>reportTarget({listingId:x.id,userId:x.sellerId}));
  $(".detail-actions").append(shareButton,reportButton);
  $("#detailFav").onclick=()=>{toggleFavorite(x.id);showDetail(x.id)};
  $$(".detail-thumbs button").forEach(button=>button.onclick=()=>{setBackground($("#detailMainImage"),images[Number(button.dataset.imageIndex)]);$$(".detail-thumbs button").forEach(item=>item.classList.toggle("active",item===button))});
  if(auctionActive(x))$("#bidForm").onsubmit=e=>{e.preventDefault();requireLogin(()=>placeAuctionBid(x,Number(new FormData(e.target).get("amount"))))};
}
async function placeAuctionBid(x,amount){
  const message=$("#bidMessage"),button=$("#bidForm button");
  if((x.sellerId&&x.sellerId===user?.id)||(!x.sellerId&&x.seller===user?.name)){message.textContent="Você não pode dar lance no próprio leilão.";return}
  if(amount<=auctionValue(x)){message.textContent="O lance precisa superar o valor atual.";return}
  button.disabled=true;button.textContent="Enviando...";
  try{
    if(window.EquinoData?.isConfigured){
      await EquinoData.placeBid(x.id,amount);
      listings=secureListings(await EquinoData.loadListings());
    }else{
      x.currentBid=amount;x.bidCount=(x.bidCount||0)+1;
      x.auctionBids=[...(x.auctionBids||[]),{amount,bidder:user.name,createdAt:new Date().toISOString()}];
      store.set("equino_listings",listings);
    }
    renderListings();showDetail(x.id);toast("Lance registrado com sucesso");
  }catch(error){message.textContent=error.message||"Não foi possível registrar o lance.";button.disabled=false;button.textContent="Dar lance"}
}
function showAuth(title="Bem-vindo ao Equino Brasil"){
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Sua conta</span><h2>${title}</h2><p class="modal-subtitle">Entre para anunciar, favoritar e conversar com vendedores.</p><div class="auth-tabs"><button class="active" data-tab="login">Entrar</button><button data-tab="register">Criar conta</button></div><form id="authForm"><div class="form-grid" id="authFields"><div class="field full"><label>E-mail</label><input type="email" required placeholder="seu@email.com"></div><div class="field full"><label>Senha</label><input type="password" required placeholder="••••••••"></div></div><div class="form-actions"><button class="button button-primary" type="submit">Entrar</button></div></form></div>`,true);
  $$(".auth-tabs button").forEach(b=>b.onclick=()=>{const reg=b.dataset.tab==="register";$$(".auth-tabs button").forEach(x=>x.classList.toggle("active",x===b));$("#authFields").innerHTML=`${reg?'<div class="field full"><label>Nome</label><input name="name" required placeholder="Seu nome completo"></div>':""}<div class="field full"><label>E-mail</label><input name="email" type="email" required placeholder="seu@email.com"></div><div class="field full"><label>Senha</label><input type="password" required placeholder="••••••••"></div>`;$("#authForm button").textContent=reg?"Criar minha conta":"Entrar"});
  $("#authForm").onsubmit=e=>{e.preventDefault();const fd=new FormData(e.target);user={name:fd.get("name")||"Visitante",email:fd.get("email")||e.target.querySelector('input[type="email"]').value};loadUserConversations();closeModal();toast("Você entrou com sucesso")};
}
function showProfile(){openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Minha conta</span><h2>Olá, ${user.name}</h2><p class="modal-subtitle">${user.email}</p><div class="form-actions"><button class="button button-ghost" id="logout">Sair da conta</button><button class="button button-primary" id="profileAnnounce">Criar anúncio</button></div></div>`,true);$("#logout").onclick=()=>{user=null;conversations=[];updateHeader();closeModal();toast("Você saiu da conta")};$("#profileAnnounce").onclick=showAnnounce}
function showAnnounce(){
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Venda seu equino</span><h2>Crie um anúncio</h2><p class="modal-subtitle">Preencha os detalhes para encontrar o comprador ideal.</p><form id="announceForm"><div class="form-grid"><div class="field"><label>Nome do animal</label><input name="name" required></div><div class="field"><label>Tipo</label><select name="type"><option>Cavalo</option><option>Égua</option><option>Potro</option><option>Mula</option><option>Pônei</option></select></div><div class="field"><label>Raça</label><input name="breed" required></div><div class="field"><label>Preço (R$)</label><input name="price" type="number" required></div><div class="field"><label>Idade</label><input name="age" placeholder="Ex.: 5 anos" required></div><div class="field"><label>Pelagem</label><input name="color" required></div><div class="field"><label>Cidade</label><input name="city" required></div><div class="field"><label>Estado</label><select name="state"><option>São Paulo</option><option>Minas Gerais</option><option>Goiás</option><option>Paraná</option><option>Rio Grande do Sul</option><option>Bahia</option></select></div><div class="field full"><label>URL da foto</label><input name="image" placeholder="Cole o endereço de uma foto (opcional)"></div><div class="field full"><label>Descrição</label><textarea name="description" required></textarea></div></div><div class="form-actions"><button class="button button-primary">Publicar anúncio</button></div></form></div>`);
  $("#announceForm").onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));listings.unshift({id:Date.now(),...d,price:+d.price,sex:"Não informado",seller:user.name,featured:false,image:d.image||seedListings[0].image});store.set("equino_listings",listings);closeModal();renderListings();toast("Anúncio publicado com sucesso")};
}
function showFavorites(){const items=listings.filter(x=>favorites.includes(x.id));openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Sua seleção</span><h2>Favoritos</h2><p class="modal-subtitle">${items.length} anúncio(s) salvo(s).</p><div class="listing-grid" id="modalListings">${items.map(x=>`<article class="card" data-id="${x.id}"><div class="card-image"></div><div class="card-body"><h3>${x.name}</h3><p>${x.breed}</p><strong>${money(x.price)}</strong></div></article>`).join("")||"<p>Você ainda não salvou nenhum anúncio.</p>"}</div></div>`);paintListingBackgrounds($("#modalListings"));$$("#modalListings .card").forEach(c=>c.onclick=()=>showDetail(+c.dataset.id))}
async function startConversation(x){
  if(x.sellerId===user?.id){toast("Este anúncio é seu");return}
  let conversation=conversations.find(c=>c.listingId===x.id&&c.otherId===x.sellerId);
  if(!conversation){conversation={key:`${x.id}:${x.sellerId}`,listingId:x.id,otherId:x.sellerId,name:x.seller,animal:x.name,messages:[]};conversations.push(conversation)}
  updateHeader();showMessages(conversation.key);
}
function showMessages(activeId){
  if(!conversations.length){openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Chat interno</span><h2>Mensagens</h2><p class="modal-subtitle">Suas conversas com anunciantes aparecerão aqui.</p></div>`);return}
  const active=conversations.find(c=>c.key===String(activeId)||c.listingId===activeId)||conversations[0];
  if(window.EquinoData?.isConfigured)EquinoData.markMessagesRead(active.otherId).catch(console.error);
  openModal(`<div class="chat-layout"><aside class="chat-list"><span class="eyebrow dark">Conversas</span>${conversations.map(c=>`<div class="chat-contact ${c===active?"active":""}" data-key="${c.key||c.listingId}"><strong>${c.name}</strong><small>Sobre ${c.animal}</small></div>`).join("")}</aside><section class="chat-main"><h3>${active.name}</h3><small>Sobre ${active.animal}</small><div class="messages">${active.messages.map(m=>`<div class="bubble ${m.mine?"mine":""}">${m.mediaType==="image"?`<a href="${m.mediaUrl}" target="_blank" rel="noopener"><img class="chat-media" src="${m.mediaUrl}" alt="${m.mediaName||"Foto enviada"}"></a>`:""}${m.mediaType==="video"?`<video class="chat-media" src="${m.mediaUrl}" controls preload="metadata"></video>`:""}${m.text?`<span>${esc(m.text)}</span>`:""}</div>`).join("")||"<p class=\"chat-empty\">Envie a primeira mensagem.</p>"}</div><form class="message-form" id="messageForm"><label class="attach-button" for="chatMedia" title="Enviar foto ou vídeo">＋</label><input class="hidden" id="chatMedia" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"><input id="messageInput" maxlength="2000" placeholder="Digite sua mensagem..."><button class="button button-primary">Enviar</button><div class="attachment-preview hidden" id="attachmentPreview"></div><div class="form-message" id="messageError"></div></form></section></div>`);
  $$(".messages .bubble").forEach((bubble,index)=>{const message=active.messages[index],time=document.createElement("time");time.textContent=message.createdAt?`${new Date(message.createdAt).toLocaleString("pt-BR")}${message.mine&&message.readAt?" · lida":""}`:"";bubble.appendChild(time);bubble.querySelectorAll("span").forEach(span=>span.textContent=message.text||"")});
  $$(".chat-contact").forEach(c=>c.onclick=()=>showMessages(c.dataset.key));
  const chatMain=$(".chat-main");
  const safety=document.createElement("div");
  safety.className="chat-safety";
  safety.innerHTML='<button class="button button-ghost danger" id="blockChatUser">Bloquear usuário</button><button class="button button-ghost" id="reportChatUser">Denunciar</button>';
  chatMain.insertBefore(safety,$(".messages"));
  $("#blockChatUser").onclick=async()=>{if(confirm("Bloquear este usuário?")){await EquinoData.blockUser(active.otherId);closeModal();toast("Usuário bloqueado")}};
  $("#reportChatUser").onclick=()=>reportTarget({userId:active.otherId,listingId:active.listingId});
  $("#chatMedia").onchange=event=>{
    const file=event.target.files[0],preview=$("#attachmentPreview");if(!file)return;
    const image=file.type.startsWith("image/"),video=file.type.startsWith("video/");
    if(!image&&!video){$("#messageError").textContent="Selecione uma foto ou vídeo.";event.target.value="";return}
    if(file.size>(image?8:40)*1024*1024){$("#messageError").textContent=image?"A foto deve ter no máximo 8 MB.":"O vídeo deve ter no máximo 40 MB.";event.target.value="";return}
    preview.textContent=`Anexo: ${file.name}`;preview.classList.remove("hidden");
  };
  $("#messageForm").onsubmit=async e=>{
    e.preventDefault();const input=$("#messageInput"),text=input.value.trim(),file=$("#chatMedia").files[0];if(!text&&!file)return;
    try{
      if(window.EquinoData?.isConfigured){const media=file?await EquinoData.uploadChatMedia(file):null;await EquinoData.sendMessage(active.listingId,active.otherId,text,media);await syncRemoteMessages()}
      else{active.messages.push({mine:true,text});saveUserConversations()}
      showMessages(active.key||active.listingId);
    }catch(error){$("#messageError").textContent=error.message||"Não foi possível enviar a mensagem."}
  };
}
function reportTarget(target){
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Segurança</span><h2>Fazer denúncia</h2><p class="modal-subtitle">Explique o ocorrido para nossa equipe analisar.</p><form id="reportForm"><div class="field full"><label>Motivo</label><textarea name="reason" minlength="5" maxlength="1000" required></textarea></div><div class="form-actions"><button class="button button-primary">Enviar denúncia</button></div></form></div>`,true);
  $("#reportForm").onsubmit=async event=>{event.preventDefault();try{await EquinoData.report({...target,reason:new FormData(event.target).get("reason")});closeModal();toast("Denúncia enviada para análise")}catch(error){toast(error.message)}};
}
function readLocalImage(file){
  return new Promise((resolve,reject)=>{
    if(!file){resolve("");return}
    if(!file.type.startsWith("image/")){reject(new Error("Selecione um arquivo de imagem."));return}
    if(file.size>5*1024*1024){reject(new Error("A foto deve ter no máximo 5 MB."));return}
    const reader=new FileReader();
    reader.onload=()=>{
      const image=new Image();
      image.onload=()=>{
        const scale=Math.min(1,1400/Math.max(image.width,image.height));
        const canvas=document.createElement("canvas");
        canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
        canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
        resolve(canvas.toDataURL("image/jpeg",.82));
      };
      image.onerror=()=>reject(new Error("Não foi possível preparar a foto."));
      image.src=reader.result;
    };
    reader.onerror=()=>reject(new Error("Não foi possível ler a foto."));
    reader.readAsDataURL(file);
  });
}
init();
