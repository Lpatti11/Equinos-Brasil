async function productionBootstrap() {
  if (!window.EquinoData?.isConfigured) {
    document.body.classList.add("demo-mode");
    toast("Configure o Supabase para publicar anúncios");
    return;
  }
  try {
    if(await EquinoData.acceptPasswordRecoveryLink()){
      showPasswordRecovery();
      return;
    }
    const refreshCatalog = async () => {
      listings = secureListings(await EquinoData.loadListings());
      renderListings();
    };
    await refreshCatalog();
    const sharedListing=Number(new URLSearchParams(location.search).get("listing"));
    if(sharedListing)showDetail(sharedListing);
    EquinoData.trackVisit().catch(error => console.warn("Registro de visita indisponível", error));
    EquinoData.stats().then(stats => {
      if (!stats) return;
      $("#activeListingsStat").textContent = stats.active_listings;
      $("#registeredUsersStat").textContent = stats.registered_users;
      $("#totalVisitsStat").textContent = stats.total_visits;
    }).catch(error => console.warn("Estatísticas indisponíveis", error));
    user = await EquinoData.currentUser();
    window.addEventListener("error",event=>EquinoData.reportClientError("window-error",event.message,{file:event.filename,line:event.lineno,column:event.colno}));
    window.addEventListener("unhandledrejection",event=>EquinoData.reportClientError("unhandled-rejection",event.reason?.message||String(event.reason||"Erro não identificado")));
    if(user)favorites=await EquinoData.loadFavorites();
    loadUserConversations();
    await syncRemoteMessages();
    if(user&&await EquinoData.recoverPaidListings()){
      await refreshCatalog();
      toast("Pagamento encontrado. Seu anúncio foi publicado.");
    }
    updateHeader();
    renderListings();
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

function showPasswordRecovery(){
  history.replaceState({},"",location.pathname);
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Recuperação de conta</span><h2>Crie uma nova senha</h2><p class="modal-subtitle">Escolha uma senha com pelo menos 8 caracteres.</p><form id="newPasswordForm"><div class="form-grid"><div class="field full"><label>Nova senha</label><input name="password" type="password" minlength="8" autocomplete="new-password" required></div><div class="field full"><label>Confirmar nova senha</label><input name="confirmation" type="password" minlength="8" autocomplete="new-password" required></div></div><div class="form-message" id="newPasswordMessage"></div><div class="form-actions"><button class="button button-primary">Alterar senha</button></div></form></div>`,true);
  $("#newPasswordForm").onsubmit=async event=>{
    event.preventDefault();
    const values=new FormData(event.target),password=values.get("password");
    if(password!==values.get("confirmation")){$("#newPasswordMessage").textContent="As senhas não são iguais.";return}
    const button=event.target.querySelector("button");button.disabled=true;button.textContent="Alterando...";
    try{await EquinoData.updatePassword(password);closeModal();toast("Senha alterada. Entre novamente.");showAuth("Senha alterada com sucesso")}
    catch(error){$("#newPasswordMessage").textContent=error.message||"Não foi possível alterar a senha.";button.disabled=false;button.textContent="Tentar novamente"}
  };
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
  }else if(status==="pending")toast("Pagamento pendente. O anúncio será publicado automaticamente quando o pagamento for aprovado.");
  else if(status==="failure")toast("Pagamento não aprovado. Nenhum anúncio foi publicado.");
}

function showAuth(title = "Bem-vindo ao Equino Brasil") {
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Sua conta</span><h2>${title}</h2><p class="modal-subtitle">Entre para anunciar, favoritar e conversar com vendedores.</p><div class="auth-tabs"><button class="active" data-tab="login">Entrar</button><button data-tab="register">Criar conta</button></div><form id="authForm" data-mode="login"><div class="form-grid" id="authFields"><div class="field full"><label>E-mail</label><input name="email" type="email" autocomplete="email" required placeholder="seu@email.com"></div><div class="field full"><label>Senha</label><input name="password" type="password" autocomplete="current-password" minlength="6" required placeholder="Mínimo de 6 caracteres"></div></div><div class="form-message" id="authMessage"></div><div class="form-actions"><button class="button button-primary" type="submit">Entrar</button></div></form></div>`, true);
  const recovery=document.createElement("button");recovery.type="button";recovery.className="button button-ghost";recovery.textContent="Recuperar senha";
  recovery.onclick=async()=>{const email=$("#authForm [name=email]")?.value;if(!email){$("#authMessage").textContent="Informe seu e-mail primeiro.";return}recovery.disabled=true;try{await EquinoData.resetPassword(email);$("#authMessage").textContent="Enviamos um link para seu e-mail. Abra-o para criar uma nova senha."}catch(error){$("#authMessage").textContent=error.message||"Não foi possível enviar o link."}finally{recovery.disabled=false}};
  $("#authForm .form-actions").prepend(recovery);
  $$(".auth-tabs button").forEach(button => button.onclick = () => {
    const registerMode = button.dataset.tab === "register";
    $$(".auth-tabs button").forEach(tab => tab.classList.toggle("active", tab === button));
    $("#authForm").dataset.mode = registerMode ? "register" : "login";
    $("#authFields").innerHTML = `${registerMode ? '<div class="field full"><label>Nome</label><input name="name" autocomplete="name" required placeholder="Seu nome completo"></div>' : ""}<div class="field full"><label>E-mail</label><input name="email" type="email" autocomplete="email" required placeholder="seu@email.com"></div><div class="field full"><label>Senha</label><input name="password" type="password" minlength="6" required placeholder="Mínimo de 6 caracteres"></div>`;
    $("#authForm button[type=submit]").textContent = registerMode ? "Criar minha conta" : "Entrar";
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
  openModal(`<div class="modal-content-pad"><div class="profile-heading"><span class="profile-avatar">${user.name.trim()[0].toUpperCase()}</span><div><span class="eyebrow dark">Minha conta</span><h2>${user.name}</h2><p class="modal-subtitle">${user.email}</p></div></div><div class="profile-stats"><div><strong>${mine.length}</strong><span>Cavalos anunciados</span></div><div><strong>${favorites.length}</strong><span>Favoritos</span></div><div><strong>${conversations.length}</strong><span>Conversas</span></div></div><div class="profile-menu"><button id="myListings">Meus cavalos anunciados</button><button id="profileAnnounce">Criar anúncio</button><button id="profileAuction">Criar leilão</button><button id="profileFavorites">Meus favoritos</button><button id="profileMessages">Minhas mensagens</button></div><div class="form-actions"><button class="button button-ghost" id="logout">Sair da conta</button></div></div>`);
  $("#logout").onclick = async () => {
    await EquinoData.logout();
    user = null;
    conversations = [];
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
  const supportButton=document.createElement("button");
  supportButton.textContent="Ajuda e solicitações";
  supportButton.onclick=showSupportCenter;
  $(".profile-menu").appendChild(supportButton);
  const verificationButton=document.createElement("button");
  verificationButton.textContent="Solicitar verificação de criador/haras";
  verificationButton.onclick=showVerificationRequest;
  $(".profile-menu").appendChild(verificationButton);
  const privacyButton=document.createElement("button");
  privacyButton.textContent="Privacidade e meus dados";
  privacyButton.onclick=showPrivacyControls;
  $(".profile-menu").appendChild(privacyButton);
  if(user.role==="admin"){
    const dashboardButton=document.createElement("button");
    dashboardButton.textContent="Painel administrativo";
    dashboardButton.onclick=showAdminDashboard;
    const accountsButton=document.createElement("button");
    accountsButton.textContent="Gerenciar contas";
    accountsButton.onclick=showAdminUsers;
    $(".profile-menu").prepend(accountsButton);
    $(".profile-menu").prepend(dashboardButton);
  }
}

function showPrivacyControls(){
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Privacidade e LGPD</span><h2>Controle seus dados</h2><p class="modal-subtitle">Baixe uma cópia das informações vinculadas à sua conta ou solicite a exclusão permanente.</p><div class="privacy-actions"><article><div><strong>Baixar meus dados</strong><span>Gera um arquivo JSON com perfil, anúncios, conversas, favoritos, denúncias e histórico financeiro.</span></div><button class="button button-ghost" id="exportAccountData">Baixar arquivo</button></article><article class="danger-zone"><div><strong>Excluir minha conta</strong><span>Remove permanentemente anúncios, conversas, favoritos e arquivos. Registros financeiros obrigatórios ficam anonimizados.</span></div><button class="button button-ghost danger" id="deleteMyAccount">Excluir conta</button></article></div><div class="form-message" id="privacyMessage"></div></div>`,true);
  $("#exportAccountData").onclick=async event=>{
    const button=event.currentTarget;button.disabled=true;button.textContent="Preparando...";
    try{
      const result=await EquinoData.accountPrivacy("export");
      const blob=new Blob([JSON.stringify(result.export,null,2)],{type:"application/json"});
      const link=document.createElement("a");
      link.href=URL.createObjectURL(blob);
      link.download=`equino-brasil-meus-dados-${new Date().toISOString().slice(0,10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
      $("#privacyMessage").textContent="Arquivo gerado com sucesso.";
    }catch(error){$("#privacyMessage").textContent=error.message}
    finally{button.disabled=false;button.textContent="Baixar arquivo"}
  };
  $("#deleteMyAccount").onclick=()=>{
    if(user.role==="admin"){$("#privacyMessage").textContent="A conta administradora principal não pode ser excluída por esta opção.";return}
    openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Ação permanente</span><h2>Excluir sua conta?</h2><p class="modal-subtitle">Seus anúncios, conversas, favoritos, lances e arquivos serão removidos. Esta ação não pode ser desfeita.</p><form id="deleteAccountForm"><div class="field full"><label>Digite EXCLUIR para confirmar</label><input name="confirmation" autocomplete="off" required></div><div class="form-message" id="deleteAccountMessage"></div><div class="form-actions"><button type="button" class="button button-ghost" id="cancelDeleteAccount">Cancelar</button><button class="button button-ghost danger" type="submit">Excluir permanentemente</button></div></form></div>`,true);
    $("#cancelDeleteAccount").onclick=showPrivacyControls;
    $("#deleteAccountForm").onsubmit=async event=>{
      event.preventDefault();
      const confirmation=new FormData(event.target).get("confirmation");
      if(confirmation!=="EXCLUIR"){$("#deleteAccountMessage").textContent="Digite EXCLUIR exatamente como mostrado.";return}
      const button=event.target.querySelector("[type=submit]");button.disabled=true;button.textContent="Excluindo...";
      try{
        await EquinoData.accountPrivacy("delete",{confirmation});
        try{await EquinoData.logout()}catch{}
        user=null;favorites=[];conversations=[];
        listings=secureListings(await EquinoData.loadListings());
        closeModal();updateHeader();renderListings();toast("Sua conta e seus dados foram excluídos.");
      }catch(error){$("#deleteAccountMessage").textContent=error.message;button.disabled=false;button.textContent="Excluir permanentemente"}
    };
  };
}

async function showAdminUsers(){
  try{
    const {users}=await EquinoData.adminUsers();
    openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Administração</span><h2>Gerenciar contas</h2><form id="adminCreateUser"><div class="form-grid"><div class="field"><label>Nome</label><input name="name" required></div><div class="field"><label>E-mail</label><input name="email" type="email" required></div><div class="field full"><label>Senha temporária</label><input name="password" type="password" minlength="8" required></div></div><div class="form-actions"><button class="button button-primary">Adicionar conta</button></div></form><div class="admin-users">${users.map(account=>`<article><div><strong>${esc(account.name||"Sem nome")}</strong><span>${esc(account.email)}</span><small>Criada em ${new Date(account.createdAt).toLocaleString("pt-BR")}</small></div>${account.isAdmin?`<span class="tag-static">${account.isCurrent?"Administrador atual":"Administrador"}</span>`:`<button class="button button-ghost danger" data-delete-user="${account.id}">Excluir conta</button>`}</article>`).join("")}</div><div class="form-message" id="adminMessage"></div></div>`);
    $("#adminCreateUser").onsubmit=async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.target));try{await EquinoData.adminUsers("create",values);toast("Conta adicionada");showAdminUsers()}catch(error){$("#adminMessage").textContent=error.message}};
    $$("[data-delete-user]").forEach(button=>button.onclick=async()=>{if(!confirm("Excluir esta conta e todos os dados relacionados?"))return;try{await EquinoData.adminUsers("delete",{userId:button.dataset.deleteUser});toast("Conta excluída");showAdminUsers()}catch(error){$("#adminMessage").textContent=error.message}});
  }catch(error){toast(error.message)}
}

async function showAdminDashboard(){
  try{
    const data=await EquinoData.adminModeration();
    const profileMap=new Map(data.profiles.map(profile=>[profile.id,profile]));
    const profileName=id=>id?esc(profileMap.get(id)?.name||"Conta não encontrada"):"Sistema/administrador";
    const date=value=>value?new Date(value).toLocaleString("pt-BR"):"Não informado";
    const status=value=>esc(String(value||"pendente").replaceAll("_"," "));
    const openReports=data.reports.filter(item=>["open","reviewing"].includes(item.status));
    const pendingVerifications=data.verifications.filter(item=>item.status==="pending");
    const recentListings=data.listings.slice(0,50);
    const managedProfiles=data.profiles.filter(profile=>profile.role!=="admin").slice(0,50);
    openModal(`<div class="modal-content-pad admin-dashboard"><span class="eyebrow dark">Administração</span><h2>Painel de moderação</h2><p class="modal-subtitle">Analise pendências e acompanhe as ações realizadas na plataforma.</p><div class="admin-summary"><article><strong>${data.summary.openReports}</strong><span>Denúncias abertas</span></article><article><strong>${data.summary.pendingVerifications}</strong><span>Verificações pendentes</span></article><article><strong>${data.summary.pausedListings+data.summary.rejectedListings}</strong><span>Anúncios moderados</span></article><article><strong>${data.summary.blockedUsers}</strong><span>Contas bloqueadas</span></article><article><strong>${data.summary.pendingPayments}</strong><span>Pagamentos pendentes</span></article><article><strong>${data.summary.openSupportRequests}</strong><span>Solicitações abertas</span></article><article><strong>${data.summary.unresolvedErrors}</strong><span>Erros não resolvidos</span></article><article><strong>${data.summary.failedNotifications}</strong><span>E-mails com falha</span></article></div><section class="admin-section"><h3>Denúncias para analisar</h3><div class="moderation-list">${openReports.map(item=>`<article class="moderation-item"><div><strong>${profileName(item.reported_user_id)}</strong><span>${esc(item.reason)}</span><small>${status(item.status)} · ${date(item.created_at)}${item.listing_id?` · anúncio #${item.listing_id}`:""}</small></div><div class="moderation-actions"><button data-report-id="${item.id}" data-report-status="reviewing">Em análise</button><button data-report-id="${item.id}" data-report-status="resolved">Resolver</button><button data-report-id="${item.id}" data-report-status="dismissed">Descartar</button></div></article>`).join("")||"<p>Nenhuma denúncia pendente.</p>"}</div></section><section class="admin-section"><h3>Verificação de criadores e haras</h3><div class="moderation-list">${pendingVerifications.map(item=>`<article class="moderation-item"><div><strong>${profileName(item.user_id)}</strong><span>${esc(item.document_reference)}</span><small>${esc(item.notes||"Sem observações")} · ${date(item.created_at)}</small></div><div class="moderation-actions"><button data-verification-id="${item.id}" data-verification-status="approved">Aprovar</button><button data-verification-id="${item.id}" data-verification-status="rejected">Rejeitar</button></div></article>`).join("")||"<p>Nenhuma verificação pendente.</p>"}</div></section><section class="admin-section"><h3>Anúncios recentes</h3><div class="moderation-list">${recentListings.map(item=>`<article class="moderation-item"><div><strong>${esc(item.name)}</strong><span>${profileName(item.seller_id)} · ${item.sale_type==="auction"?"Leilão":"Venda direta"}</span><small>${status(item.status)} · ${date(item.created_at)}${item.rejection_reason?` · ${esc(item.rejection_reason)}`:""}</small></div><div class="moderation-actions"><button data-listing-id="${item.id}" data-listing-status="active">Ativar</button><button data-listing-id="${item.id}" data-listing-status="paused">Pausar</button><button data-listing-id="${item.id}" data-listing-status="rejected">Rejeitar</button></div></article>`).join("")||"<p>Nenhum anúncio encontrado.</p>"}</div></section><section class="admin-section"><h3>Contas</h3><div class="moderation-list">${managedProfiles.map(profile=>{const blocked=profile.blocked_until&&new Date(profile.blocked_until).getTime()>Date.now();return`<article class="moderation-item"><div><strong>${esc(profile.name)}</strong><span>${profile.verified?"Criador verificado":"Não verificado"}</span><small>${blocked?`Bloqueada até ${date(profile.blocked_until)}`:`Criada em ${date(profile.created_at)}`}</small></div><div class="moderation-actions">${blocked?`<button data-user-id="${profile.id}" data-user-operation="unblock">Desbloquear</button>`:`<button data-user-id="${profile.id}" data-user-operation="block">Bloquear 7 dias</button>`}<button data-user-id="${profile.id}" data-user-operation="${profile.verified?"unverify":"verify"}">${profile.verified?"Remover verificação":"Verificar"}</button></div></article>`}).join("")||"<p>Nenhuma conta encontrada.</p>"}</div></section><section class="admin-section"><h3>Auditoria administrativa</h3><div class="moderation-list audit-list">${data.auditLogs.slice(0,30).map(item=>`<article class="moderation-item"><div><strong>${profileName(item.admin_id)} · ${esc(item.action)}</strong><span>${esc(item.target_type)} #${esc(item.target_id||"-")}</span><small>${date(item.created_at)}</small></div></article>`).join("")||"<p>Nenhuma ação registrada.</p>"}</div></section><div class="form-message" id="adminDashboardMessage"></div></div>`);
    const paymentSection=document.createElement("section");
    paymentSection.className="admin-section";
    setSafeHtml(paymentSection,`<h3>Pagamentos recentes</h3><div class="moderation-list">${data.payments.slice(0,30).map(payment=>`<article class="moderation-item"><div><strong>${money(Number(payment.amount))} · ${status(payment.status)}</strong><span>${profileName(payment.user_id)}</span><small>${date(payment.updated_at||payment.created_at)}</small></div></article>`).join("")||"<p>Nenhum pagamento encontrado.</p>"}</div>`);
    $(".audit-list").closest(".admin-section").before(paymentSection);
    const operationsSection=document.createElement("section");
    operationsSection.className="admin-section";
    const unresolved=data.operationalLogs.filter(item=>!item.resolved_at);
    setSafeHtml(operationsSection,`<h3>Erros operacionais</h3><div class="moderation-list">${unresolved.slice(0,50).map(item=>`<article class="moderation-item"><div><strong>${status(item.level)} · ${esc(item.source)}</strong><span>${esc(item.message)}</span><small>${profileName(item.user_id)} · ${date(item.created_at)}</small></div><div class="moderation-actions"><button data-log-id="${item.id}">Marcar resolvido</button></div></article>`).join("")||"<p>Nenhum erro operacional aberto.</p>"}</div>`);
    $(".audit-list").closest(".admin-section").before(operationsSection);
    const notificationsSection=document.createElement("section");
    notificationsSection.className="admin-section";
    setSafeHtml(notificationsSection,`<h3>Entregas de e-mail</h3><div class="moderation-list">${data.notifications.slice(0,50).map(item=>`<article class="moderation-item"><div><strong>${esc(item.template)} · ${status(item.status)}</strong><span>${profileName(item.user_id)}</span><small>${date(item.updated_at||item.created_at)}${item.error_message?` · ${esc(item.error_message)}`:""}</small></div></article>`).join("")||"<p>Nenhuma notificação registrada.</p>"}</div>`);
    $(".audit-list").closest(".admin-section").before(notificationsSection);
    const supportSection=document.createElement("section");
    supportSection.className="admin-section";
    const openSupport=data.supportRequests.filter(item=>["open","reviewing"].includes(item.status));
    setSafeHtml(supportSection,`<h3>Ajuda e reembolsos</h3><div class="moderation-list">${openSupport.map(item=>`<article class="moderation-item"><div><strong>Protocolo #${item.id} · ${esc(item.subject)}</strong><span>${profileName(item.user_id)} · ${esc(item.message)}</span><small>${status(item.type)} · ${status(item.status)} · ${date(item.created_at)}${item.payment_id?` · pagamento #${item.payment_id}`:""}</small></div><div class="moderation-actions"><button data-support-id="${item.id}" data-support-status="reviewing">Em análise</button><button data-support-id="${item.id}" data-support-status="resolved">Resolver</button><button data-support-id="${item.id}" data-support-status="rejected">Rejeitar</button></div></article>`).join("")||"<p>Nenhuma solicitação aberta.</p>"}</div>`);
    $(".audit-list").closest(".admin-section").before(supportSection);
    const run=async(action,payload)=>{
      const message=$("#adminDashboardMessage");
      message.textContent="Salvando ação...";
      try{await EquinoData.adminModeration(action,payload);toast("Ação administrativa registrada");showAdminDashboard()}
      catch(error){message.textContent=error.message}
    };
    $$("[data-report-id]").forEach(button=>button.onclick=()=>run("update-report",{reportId:Number(button.dataset.reportId),status:button.dataset.reportStatus,notes:button.dataset.reportStatus==="resolved"?prompt("Observação da resolução (opcional):")||"":""}));
    $$("[data-verification-id]").forEach(button=>button.onclick=()=>run("update-verification",{requestId:Number(button.dataset.verificationId),status:button.dataset.verificationStatus,notes:button.dataset.verificationStatus==="rejected"?prompt("Motivo da rejeição (opcional):")||"":""}));
    $$("[data-listing-id]").forEach(button=>button.onclick=()=>{const rejected=button.dataset.listingStatus==="rejected";const notes=rejected?prompt("Informe o motivo da rejeição:"):"";if(rejected&&(!notes||notes.trim().length<5))return;run("update-listing",{listingId:Number(button.dataset.listingId),status:button.dataset.listingStatus,notes:notes||""})});
    $$("[data-user-id]").forEach(button=>button.onclick=()=>run("update-user",{userId:button.dataset.userId,operation:button.dataset.userOperation,days:button.dataset.userOperation==="block"?7:undefined}));
    $$("[data-support-id]").forEach(button=>button.onclick=()=>{const status=button.dataset.supportStatus;const notes=status==="reviewing"?"":prompt("Informe a resposta que será enviada ao usuário:")||"";if(status!=="reviewing"&&notes.trim().length<5)return;run("update-support",{requestId:Number(button.dataset.supportId),status,notes})});
    $$("[data-log-id]").forEach(button=>button.onclick=()=>run("resolve-log",{logId:Number(button.dataset.logId)}));
  }catch(error){toast(error.message)}
}

async function showMyListings() {
  const mine=secureListings(await EquinoData.loadMyListings());
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Minha conta</span><h2>Meus cavalos anunciados</h2><p class="modal-subtitle">${mine.length} publicação(ões).</p><div class="listing-grid profile-listings" id="myListingGrid">${mine.map(x=>`<article class="card" data-id="${x.id}"><div class="card-image"><span class="tag ${x.saleType==="auction"?"auction-tag":""}">${x.saleType==="auction"?"Leilão":"Anúncio"}</span></div><div class="card-body"><h3>${x.name}</h3><p>${x.breed}</p><strong>${money(auctionValue(x))}</strong><button class="delete-listing" data-delete-id="${x.id}">Excluir anúncio</button></div></article>`).join("")||"<p>Você ainda não publicou nenhum cavalo.</p>"}</div><div class="form-actions"><button class="button button-ghost" id="myAuction">Criar leilão</button><button class="button button-primary" id="myAnnounce">Criar anúncio</button></div></div>`);
  paintListingBackgrounds($("#myListingGrid"));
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
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Gerenciar anúncio</span><h2>Editar ${item.name}</h2><form id="editListingForm"><div class="form-grid"><div class="field"><label>Nome</label><input name="name" value="${item.name}" required></div><div class="field"><label>Preço</label><input name="price" type="number" min="1" value="${Number(item.price)}" required></div><div class="field full"><label>Descrição</label><textarea name="description" required>${item.description}</textarea></div></div><div class="form-actions"><button class="button button-primary">Salvar alterações</button></div></form></div>`);
  $("#editListingForm").onsubmit=async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.target));await EquinoData.updateListing(item.id,{name:values.name,price:Number(values.price),description:values.description});listings=secureListings(await EquinoData.loadListings());renderListings();toast("Alterações salvas");showMyListings()};
}

async function showPayments(){
  const [payments,events]=await Promise.all([EquinoData.loadPayments(),EquinoData.loadPaymentEvents()]);
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Financeiro</span><h2>Pagamentos</h2><div class="payments-list">${payments.map(payment=>`<article><strong>${money(Number(payment.amount))}</strong><span>${esc(payment.status)} · ${esc(payment.currency||"BRL")} · ${new Date(payment.created_at).toLocaleString("pt-BR")}</span><small>ID: ${esc(payment.provider_payment_id||"pendente")} · reembolso: ${esc(payment.refund_status||"não solicitado")}</small>${safeHttpUrl(payment.receipt_url)?`<a href="${safeHttpUrl(payment.receipt_url)}" target="_blank" rel="noopener">Abrir comprovante</a>`:""}${payment.status==="approved"&&!["requested","reviewing","resolved","refunded"].includes(payment.refund_status)?`<button class="button button-ghost" data-refund-payment="${payment.id}">Solicitar reembolso</button>`:""}</article>`).join("")||"<p>Nenhuma cobrança encontrada.</p>"}</div><h3>Histórico de atualizações</h3><div class="payments-list">${events.map(event=>`<article><strong>${esc(event.status)}</strong><span>${esc(event.status_detail||"Sem detalhe")} · ${new Date(event.created_at).toLocaleString("pt-BR")}</span></article>`).join("")||"<p>Nenhuma atualização registrada.</p>"}</div><div class="legal-note">Reembolsos são analisados conforme a política de anúncios e reembolsos. A solicitação não garante aprovação automática.</div></div>`);
  $$("[data-refund-payment]").forEach(button=>button.onclick=()=>showRefundRequest(Number(button.dataset.refundPayment)));
}

async function showSupportCenter(){
  try{
    const {requests}=await EquinoData.supportRequest();
    openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Atendimento</span><h2>Ajuda e solicitações</h2><p class="modal-subtitle">Abra um protocolo e acompanhe as respostas da equipe.</p><form id="supportForm"><div class="form-grid"><div class="field full"><label>Tipo</label><select name="type"><option value="technical">Problema técnico</option><option value="account">Conta e acesso</option><option value="privacy">Privacidade e dados</option></select></div><div class="field full"><label>Assunto</label><input name="subject" maxlength="160" required></div><div class="field full"><label>Descrição</label><textarea name="message" minlength="10" maxlength="3000" required></textarea></div></div><div class="form-actions"><button class="button button-primary">Abrir solicitação</button></div></form><h3>Meus protocolos</h3><div class="support-list">${requests.map(item=>`<article><strong>#${item.id} · ${esc(item.subject)}</strong><span>${esc(item.type)} · ${esc(item.status)} · ${new Date(item.created_at).toLocaleString("pt-BR")}</span><p>${esc(item.message)}</p>${item.resolution_notes?`<small>Resposta: ${esc(item.resolution_notes)}</small>`:""}</article>`).join("")||"<p>Nenhuma solicitação aberta.</p>"}</div><div class="form-message" id="supportMessage"></div></div>`,true);
    $("#supportForm").onsubmit=async event=>{
      event.preventDefault();
      const values=Object.fromEntries(new FormData(event.target));
      const button=event.target.querySelector("button");button.disabled=true;button.textContent="Enviando...";
      try{await EquinoData.supportRequest("create",values);toast("Solicitação aberta");showSupportCenter()}
      catch(error){$("#supportMessage").textContent=error.message;button.disabled=false;button.textContent="Abrir solicitação"}
    };
  }catch(error){toast(error.message)}
}

function showRefundRequest(paymentId){
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Pagamentos</span><h2>Solicitar reembolso</h2><p class="modal-subtitle">Explique o motivo da solicitação. A equipe analisará o caso conforme a política de anúncios e reembolsos.</p><form id="refundForm"><div class="field full"><label>Motivo</label><textarea name="message" minlength="10" maxlength="3000" required placeholder="Descreva o que aconteceu"></textarea></div><div class="form-actions"><button type="button" class="button button-ghost" id="cancelRefund">Cancelar</button><button class="button button-primary" type="submit">Enviar solicitação</button></div><div class="form-message" id="refundMessage"></div></form></div>`,true);
  $("#cancelRefund").onclick=showPayments;
  $("#refundForm").onsubmit=async event=>{
    event.preventDefault();
    const message=new FormData(event.target).get("message");
    const button=event.target.querySelector("[type=submit]");button.disabled=true;button.textContent="Enviando...";
    try{await EquinoData.supportRequest("create",{type:"refund",subject:"Solicitação de reembolso",message,paymentId});toast("Pedido de reembolso enviado");showSupportCenter()}
    catch(error){$("#refundMessage").textContent=error.message;button.disabled=false;button.textContent="Enviar solicitação"}
  };
}

function showVerificationRequest(){
  openModal(`<div class="modal-content-pad"><span class="eyebrow dark">Confiança</span><h2>Solicitar verificação</h2><form id="verificationForm"><div class="field full"><label>Referência do documento</label><input name="document" maxlength="500" required placeholder="CNPJ, registro do haras ou documento profissional"></div><div class="field full"><label>Observações</label><textarea name="notes" maxlength="2000"></textarea></div><div class="form-actions"><button class="button button-primary">Enviar para análise</button></div></form></div>`,true);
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
  $(".payment-notice span").textContent="Pague com Pix, débito ou crédito. O anúncio será publicado automaticamente após o pagamento.";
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
    preview.replaceChildren(...files.map(file=>{
      const item=document.createElement("span");
      setBackground(item,URL.createObjectURL(file));
      return item;
    }));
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
