async function productionBootstrap() {
  if (!window.EquinoData?.isConfigured) {
    document.body.classList.add("demo-mode");
    toast("Configure o Supabase para publicar anúncios");
    return;
  }
  try {
    await EquinoData.trackVisit();
    user = await EquinoData.currentUser();
    if(user)favorites=await EquinoData.loadFavorites();
    loadUserConversations();
    await syncRemoteMessages();
    const remoteListings = await EquinoData.loadListings();
    if (remoteListings?.length) listings = secureListings(remoteListings);
    if(user&&await EquinoData.recoverPaidListings()){
      listings=secureListings(await EquinoData.loadListings());
      toast("Pagamento encontrado. Seu anúncio foi enviado para análise.");
    }
    const siteStats = await EquinoData.stats();
    if (siteStats) {
      $("#activeListingsStat").textContent = siteStats.active_listings;
      $("#registeredUsersStat").textContent = `${siteStats.registered_users} usuários`;
      $("#totalVisitsStat").textContent = `${siteStats.total_visits} visitas`;
    }
    updateHeader();
    renderListings();
    const sharedListing=Number(new URLSearchParams(location.search).get("listing"));
    if(sharedListing)setTimeout(()=>showDetail(sharedListing),0);
    EquinoData.subscribeToAuctions(async () => {
      listings = secureListings(await EquinoData.loadListings());
      renderListings();
      const openAuction=$("[data-auction-detail]");
      if(openAuction)showDetail(Number(openAuction.dataset.auctionDetail));
    });
    EquinoData.subscribeToMessages(async () => {
      const activeKey=$(".chat-contact.active")?.dataset.key;
      await syncRemoteMessages();
      favorites=await EquinoData.loadFavorites();
      const openChat=$("#messageForm");
      if(openChat&&conversations.length)showMessages(activeKey||conversations[0].key);
      else if(user)toast("Você recebeu uma nova mensagem");
    });
    handlePaymentReturn();
  } catch (error) {
    console.error(error);
    toast("Não foi possível conectar ao banco agora");
  }
}

async function handlePaymentReturn() {
  const params=new URLSearchParams(location.search);
  const status=params.get("payment");
  const paymentId=params.get("payment_id")||params.get("collection_id");
  if(!status)return;
  history.replaceState({}, "", location.pathname);
  if(status==="success"){
    toast("Confirmando pagamento e publicando anúncio...");
    try{
      if(paymentId)await EquinoData.confirmListingPayment(paymentId);
    }catch(error){toast(error.message)}
    for(let attempt=0;attempt<5;attempt++){
      await new Promise(resolve=>setTimeout(resolve,2000));
      listings=secureListings(await EquinoData.loadListings());
      renderListings();
    }
  }else if(status==="pending")toast("Pagamento pendente. O anúncio será publicado após a aprovação.");
  else if(status==="failure")toast("Pagamento não aprovado. Nenhum anúncio foi publicado.");
}

function showAuth(title = "Bem-vindo ao Equino Brasil") {
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Sua conta segura</span><h2>${title}</h2><p class="modal-subtitle">Entre para anunciar, favoritar e conversar com vendedores.</p><div class="auth-tabs"><button class="active" data-tab="login">Entrar</button><button data-tab="register">Criar conta</button></div><form id="authForm" data-mode="login"><div class="form-grid" id="authFields"><div class="field full"><label>E-mail</label><input name="email" type="email" autocomplete="email" required placeholder="seu@email.com"></div><div class="field full"><label>Senha</label><input name="password" type="password" autocomplete="current-password" minlength="6" required placeholder="Mínimo de 6 caracteres"></div></div><div class="form-message" id="authMessage"></div><div class="form-actions"><button class="button button-primary" type="submit">Entrar com segurança</button></div></form></div>`, true);
  const recovery=document.createElement("button");recovery.type="button";recovery.className="button button-ghost";recovery.textContent="Recuperar senha";
  recovery.onclick=async()=>{const email=$("#authForm [name=email]")?.value;if(!email){$("#authMessage").textContent="Informe seu e-mail primeiro.";return}await EquinoData.resetPassword(email);$("#authMessage").textContent="Link de recuperação enviado para seu e-mail."};
  $("#authForm .form-actions").prepend(recovery);
  $$(".auth-tabs button").forEach(button => button.onclick = () => {
    const registerMode = button.dataset.tab === "register";
    $$(".auth-tabs button").forEach(tab => tab.classList.toggle("active", tab === button));
    $("#authForm").dataset.mode = registerMode ? "register" : "login";
    $("#authFields").innerHTML = `${registerMode ? '<div class="field full"><label>Nome</label><input name="name" autocomplete="name" required placeholder="Seu nome completo"></div>' : ""}<div class="field full"><label>E-mail</label><input name="email" type="email" autocomplete="email" required placeholder="seu@email.com"></div><div class="field full"><label>Senha</label><input name="password" type="password" minlength="6" required placeholder="Mínimo de 6 caracteres"></div>`;
    $("#authForm button").textContent = registerMode ? "Criar minha conta" : "Entrar com segurança";
  });
  $("#authForm").onsubmit = async event => {
    event.preventDefault();
    const form = event.target, button = form.querySelector("button"), values = new FormData(form);
    loginAttempts=loginAttempts.filter(time=>time>Date.now()-600000);
    if(form.dataset.mode==="login"&&loginAttempts.length>=5){$("#authMessage").textContent="Muitas tentativas. Aguarde 10 minutos.";return}
    if(form.dataset.mode==="login")loginAttempts.push(Date.now());
    button.disabled = true;
    button.textContent = "Aguarde...";
    try {
      if (EquinoData.isConfigured) {
        user = form.dataset.mode === "register" ? await EquinoData.register(values.get("name"), values.get("email"), values.get("password")) : await EquinoData.login(values.get("email"), values.get("password"));
      } else {
        user = { name: values.get("name") || values.get("email").split("@")[0], email: values.get("email") };
        store.set("equino_user", user);
      }
      loadUserConversations();
      await syncRemoteMessages();
      closeModal();
      toast(form.dataset.mode === "register" ? "Conta criada com sucesso" : "Login realizado com sucesso");
    } catch (error) {
      $("#authMessage").textContent = error.message || "Não foi possível entrar.";
      button.disabled = false;
      button.textContent = "Tentar novamente";
    }
  };
}

function showProfile() {
  const mine=listings.filter(item=>item.sellerId===user.id||(!item.sellerId&&item.seller===user.name));
  openModal(`<div class="modal-content-pad"><div class="profile-heading"><span class="profile-avatar">${user.name.trim()[0].toUpperCase()}</span><div><span class="eyebrow dark">Minha conta</span><h2>${user.name}</h2><p class="modal-subtitle">${user.email}</p></div></div><div class="profile-stats"><div><strong>${mine.length}</strong><span>Cavalos anunciados</span></div><div><strong>${favorites.length}</strong><span>Favoritos</span></div><div><strong>${conversations.length}</strong><span>Conversas</span></div></div><div class="profile-menu"><button id="myListings">Meus cavalos anunciados</button><button id="profileAnnounce">Criar anúncio</button><button id="profileAuction">Criar leilão</button><button id="profileFavorites">Meus favoritos</button><button id="profileMessages">Minhas mensagens</button></div><div class="account-security"><strong>Conta protegida</strong><span>${EquinoData.isConfigured ? "Dados salvos no banco e senha protegida." : "Modo demonstração local."}</span></div><div class="form-actions"><button class="button button-ghost" id="logout">Sair da conta</button></div></div>`);
  $("#logout").onclick = async () => {
    await EquinoData.logout();
    user = null;
    conversations = [];
    store.set("equino_user", null);
    updateHeader();
    closeModal();
    toast("Você saiu da conta");
  };
  $("#myListings").onclick = showMyListings;
  $("#profileAnnounce").onclick = () => showAnnounce("direct");
  $("#profileAuction").onclick = () => showAnnounce("auction");
  $("#profileFavorites").onclick = showFavorites;
  $("#profileMessages").onclick = showMessages;
  const paymentsButton=document.createElement("button");
  paymentsButton.textContent="Pagamentos e comprovantes";
  paymentsButton.onclick=showPayments;
  $(".profile-menu").appendChild(paymentsButton);
  const verificationButton=document.createElement("button");
  verificationButton.textContent="Solicitar verificação de criador/haras";
  verificationButton.onclick=showVerificationRequest;
  $(".profile-menu").appendChild(verificationButton);
}

async function showMyListings() {
  const mine=secureListings(await EquinoData.loadMyListings());
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Minha conta</span><h2>Meus cavalos anunciados</h2><p class="modal-subtitle">${mine.length} publicação(ões).</p><div class="listing-grid profile-listings" id="myListingGrid">${mine.map(x=>`<article class="card" data-id="${x.id}"><div class="card-image" style="background-image:url('${x.image}')"><span class="tag ${x.saleType==="auction"?"auction-tag":""}">${x.saleType==="auction"?"Leilão":"Anúncio"}</span></div><div class="card-body"><h3>${x.name}</h3><p>${x.breed}</p><strong>${money(auctionValue(x))}</strong><button class="delete-listing" data-delete-id="${x.id}">Excluir anúncio</button></div></article>`).join("")||"<p>Você ainda não publicou nenhum cavalo.</p>"}</div><div class="form-actions"><button class="button button-ghost" id="myAuction">Criar leilão</button><button class="button button-primary" id="myAnnounce">Criar anúncio</button></div></div>`);
  $$("#myListingGrid .card").forEach(card=>card.onclick=event=>{if(!event.target.closest(".delete-listing"))showDetail(+card.dataset.id)});
  $$(".delete-listing").forEach(button=>button.onclick=()=>deleteOwnListing(+button.dataset.deleteId));
  $$("#myListingGrid .card").forEach(card=>{
    const actions=document.createElement("div");actions.className="listing-owner-actions";
    actions.innerHTML='<button data-action="edit">Editar</button><button data-action="pause">Pausar/reativar</button><button data-action="sold">Marcar vendido</button>';
    card.querySelector(".card-body").appendChild(actions);
    actions.onclick=async event=>{event.stopPropagation();const action=event.target.dataset.action;if(!action)return;const item=mine.find(x=>x.id===Number(card.dataset.id));if(action==="edit")showEditListing(item);else{await EquinoData.updateListing(item.id,{status:action==="sold"?"sold":item.status==="active"?"paused":"active"});toast("Anúncio atualizado");showMyListings()}};
  });
  $("#myAuction").onclick=()=>showAnnounce("auction");
  $("#myAnnounce").onclick=()=>showAnnounce("direct");
}

function showEditListing(item){
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Gerenciar anúncio</span><h2>Editar ${esc(item.name)}</h2><form id="editListingForm"><div class="form-grid"><div class="field"><label>Nome</label><input name="name" value="${esc(item.name)}" required></div><div class="field"><label>Preço</label><input name="price" type="number" min="1" value="${Number(item.price)}" required></div><div class="field full"><label>Descrição</label><textarea name="description" required>${esc(item.description)}</textarea></div></div><div class="form-actions"><button class="button button-primary">Salvar alterações</button></div></form></div>`);
  $("#editListingForm").onsubmit=async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.target));await EquinoData.updateListing(item.id,{name:values.name,price:Number(values.price),description:values.description});listings=secureListings(await EquinoData.loadListings());renderListings();toast("Alterações salvas");showMyListings()};
}

async function showPayments(){
  const payments=await EquinoData.loadPayments();
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Financeiro</span><h2>Pagamentos</h2><div class="payments-list">${payments.map(payment=>`<article><strong>${money(Number(payment.amount))}</strong><span>${esc(payment.status)} · ${new Date(payment.created_at).toLocaleString("pt-BR")}</span><small>ID: ${esc(payment.provider_payment_id||"pendente")}</small></article>`).join("")||"<p>Nenhuma cobrança encontrada.</p>"}</div><div class="legal-note">Reembolsos são analisados conforme a política de anúncios e reembolsos.</div></div>`);
}

function showVerificationRequest(){
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Confiança</span><h2>Solicitar verificação</h2><form id="verificationForm"><div class="field full"><label>Referência do documento</label><input name="document" required placeholder="CNPJ, registro do haras ou documento profissional"></div><div class="field full"><label>Observações</label><textarea name="notes"></textarea></div><div class="form-actions"><button class="button button-primary">Enviar para análise</button></div></form></div>`,true);
  $("#verificationForm").onsubmit=async event=>{event.preventDefault();const values=new FormData(event.target);await EquinoData.requestVerification(values.get("document"),values.get("notes"));closeModal();toast("Solicitação enviada para análise")};
}

async function deleteOwnListing(id){
  if(!confirm("Tem certeza que deseja excluir este anúncio? Esta ação não pode ser desfeita."))return;
  try{
    await EquinoData.deleteListing(id);
    listings=listings.filter(item=>item.id!==id);
    favorites=favorites.filter(item=>item!==id);
    store.set("equino_favorites",favorites);
    renderListings();updateHeader();showMyListings();toast("Anúncio excluído");
  }catch(error){toast(error.message||"Não foi possível excluir o anúncio")}
}

function showAnnounce(initialSaleType = "direct") {
  const tomorrow=new Date(Date.now()+86400000);tomorrow.setSeconds(0,0);
  const minimumDeadline=new Date(Date.now()-new Date().getTimezoneOffset()*60000+3600000).toISOString().slice(0,16);
  const suggestedDeadline=new Date(tomorrow.getTime()-tomorrow.getTimezoneOffset()*60000).toISOString().slice(0,16);
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Venda seu equino</span><h2>${initialSaleType==="auction"?"Criar leilão":"Criar anúncio"}</h2><p class="modal-subtitle">Adicione os dados e fotos do animal.</p><div class="payment-notice"><strong>Taxa de publicação: R$ 10,00</strong><span>Pague com Pix, débito ou crédito. O anúncio será publicado após a aprovação.</span></div><form id="announceForm"><div class="form-grid"><div class="field full"><label>Formato da venda</label><select name="saleType" id="saleType"><option value="direct">Venda direta</option><option value="auction">Leilão ao vivo</option></select></div><div class="field"><label>Nome do animal</label><input name="name" required></div><div class="field"><label>Tipo</label><select name="type"><option>Cavalo</option><option>Égua</option><option>Potro</option><option>Mula</option><option>Pônei</option></select></div><div class="field"><label>Raça</label><input name="breed" required></div><div class="field"><label id="priceLabel">Preço (R$)</label><input name="price" type="number" min="1" step="1" required></div><div class="field full hidden" id="auctionDeadlineField"><label>Duração do leilão</label><select id="auctionDuration"><option value="1">1 dia</option><option value="3">3 dias</option><option value="7" selected>7 dias</option><option value="15">15 dias</option><option value="30">30 dias</option><option value="custom">Escolher data e hora</option></select><input class="hidden" name="auctionEndsAt" id="auctionEndsAt" type="datetime-local" min="${minimumDeadline}" value="${suggestedDeadline}"><small>Quando o prazo terminar, novos lances serão bloqueados.</small></div><div class="field"><label>Idade</label><input name="age" placeholder="Ex.: 5 anos" required></div><div class="field"><label>Pelagem</label><input name="color" required></div><div class="field"><label>Cidade</label><input name="city" required></div><div class="field"><label>Estado</label><select name="state"><option>São Paulo</option><option>Minas Gerais</option><option>Goiás</option><option>Paraná</option><option>Rio Grande do Sul</option><option>Bahia</option></select></div><div class="field full"><label>Fotos do animal</label><label class="photo-upload" for="animalPhoto"><span>Selecionar fotos</span><small>Até 8 fotos JPG, PNG ou WebP; máximo de 5 MB por foto</small></label><input class="hidden" id="animalPhoto" name="animalPhoto" type="file" accept="image/jpeg,image/png,image/webp" multiple required><div class="photo-preview-grid hidden" id="photoPreview"></div></div><div class="field full"><label>Descrição</label><textarea name="description" required></textarea></div></div><div class="form-message" id="announceMessage"></div><div class="form-actions"><button class="button button-primary">Pagar R$ 10 e publicar</button></div></form></div>`);
  $("#saleType").value=initialSaleType;
  const documentFields=document.createElement("div");
  documentFields.className="field full animal-documents";
  documentFields.innerHTML='<label>Documento/registro do animal</label><input name="animalDocument" required placeholder="Número do registro, passaporte ou identificação"><label>Informações de saúde</label><textarea name="healthInformation" required placeholder="Vacinas, exames e condições relevantes"></textarea>';
  $("#announceForm textarea[name=description]").closest(".field").before(documentFields);
  $("#saleType").onchange=event=>{
    const auction=event.target.value==="auction";
    $("#priceLabel").textContent=auction?"Valor inicial do leilão (R$)":"Preço (R$)";
    $("#auctionDeadlineField").classList.toggle("hidden",!auction);
    $("#auctionEndsAt").required=auction&&$("#auctionDuration").value==="custom";
  };
  $("#saleType").onchange({target:$("#saleType")});
  $("#animalPhoto").onchange=event=>{
    const files=[...event.target.files],preview=$("#photoPreview");
    if(!files.length)return;
    if(files.length>8||files.some(file=>!file.type.startsWith("image/")||file.size>5*1024*1024)){ $("#announceMessage").textContent="Selecione até 8 imagens de no máximo 5 MB cada.";event.target.value="";return }
    preview.innerHTML=files.map(file=>`<span style="background-image:url('${URL.createObjectURL(file)}')"></span>`).join("");
    preview.classList.remove("hidden");
    $(".photo-upload span").textContent=`${files.length} foto(s) selecionada(s)`;
  };
  $("#auctionDuration").onchange=event=>{$("#auctionEndsAt").classList.toggle("hidden",event.target.value!=="custom");$("#auctionEndsAt").required=event.target.value==="custom"};
  $("#announceForm").onsubmit = async event => {
    event.preventDefault();
    const form = event.target, button = form.querySelector("button"), values = Object.fromEntries(new FormData(form));
    values.price=Number(values.price);
    if(values.saleType==="auction"){
      values.startingBid=values.price;
      values.auctionEndsAt=$("#auctionDuration").value==="custom"?new Date(values.auctionEndsAt).toISOString():new Date(Date.now()+Number($("#auctionDuration").value)*86400000).toISOString();
      if(new Date(values.auctionEndsAt).getTime()<=Date.now()){ $("#announceMessage").textContent="Escolha uma data futura para encerrar o leilão.";return }
    }else values.auctionEndsAt=null;
    button.disabled = true;
    button.textContent = "Publicando...";
    try {
      if(!EquinoData.isConfigured)throw new Error("Configure o Supabase antes de publicar.");
      const photos=[...form.querySelector("#animalPhoto").files];
      values.images=await EquinoData.uploadListingImages(photos);
      values.image=values.images[0];
      delete values.animalPhoto;
      const checkoutUrl=await EquinoData.createListingCheckout(values);
      location.href=checkoutUrl;
    } catch (error) {
      $("#announceMessage").textContent = error.message || "Não foi possível publicar.";
      button.disabled = false;
      button.textContent = "Tentar novamente";
    }
  };
}

productionBootstrap();
