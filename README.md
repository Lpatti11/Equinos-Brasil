# Equino Brasil

Marketplace de equinos com catalogo, anuncios, leiloes online, favoritos, chat e autenticacao.

## Rodar localmente

Abra `index.html` no navegador para visualizar a interface. Publicacao, login, fotos e pagamentos exigem Supabase e Netlify configurados.

## Ativar banco e login real

1. Crie um projeto gratuito em https://supabase.com.
2. Abra o SQL Editor e execute todo o arquivo `supabase-schema.sql`.
3. Em Project Settings > API, copie a Project URL e a chave `anon public`.
4. Preencha esses valores em `config.js`.
5. Em Authentication > URL Configuration, configure a URL publicada do site.
6. Execute novamente o arquivo SQL sempre que houver atualizacoes no banco.

## Ativar pagamentos de anuncios

Cada anuncio ou leilao custa R$ 10,00 e so e publicado depois da confirmacao do Mercado Pago.
O Checkout Pro apresenta Pix e cartoes disponiveis para o comprador. A disponibilidade de debito depende da conta e das regras do Mercado Pago.

1. Crie uma aplicacao no painel do Mercado Pago e copie o Access Token de producao.
2. Na Netlify, abra `Site configuration > Environment variables`.
3. Cadastre:
   - `MERCADO_PAGO_ACCESS_TOKEN`
   - `MERCADO_PAGO_WEBHOOK_SECRET`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. Faca um novo deploy do site.

Nunca coloque o Access Token do Mercado Pago ou a Service Role Key no `config.js`.

O Supabase armazena senhas com seguranca por meio do sistema de autenticacao; a tabela `page_visits` registra uma visita por sessao do navegador.

## Publicar 24 horas

1. Crie uma conta em https://netlify.com.
2. Use `Add new site > Deploy manually`.
3. Envie a pasta `Site C`.
4. Depois do deploy, configure o dominio desejado no painel.

O arquivo `netlify.toml` ja inclui as configuracoes de publicacao e cabecalhos de seguranca.

## O que ja esta pronto

- Cadastro e login reais pelo Supabase Auth.
- Senhas protegidas pelo sistema de autenticacao do Supabase.
- Banco para perfis, anuncios, favoritos, mensagens e visitas.
- Regras RLS para separar os dados de cada usuario.
- Contagem de uma visita por sessao do navegador.
- Carregamento e publicacao de anuncios no banco.
- Leiloes online com valor inicial, prazo definido pelo anunciante, contagem regressiva e lances em tempo real.
- Galeria com ate 8 fotos por animal e duracao de leilao escolhida pelo anunciante.
- Painel para o anunciante visualizar e excluir os proprios anuncios.
- Pagamento de R$ 10 por publicacao via Checkout Pro do Mercado Pago.
- Modo demonstracao automatico enquanto as credenciais nao forem preenchidas.
# Segurança e operação

Depois de publicar esta versão:

1. Execute novamente `supabase-schema.sql` no SQL Editor do Supabase.
2. Na Netlify, crie a variável secreta `MERCADO_PAGO_WEBHOOK_SECRET` com a assinatura secreta exibida na configuração de Webhooks do Mercado Pago.
3. Faça um novo deploy da pasta completa.
4. Configure os limites de autenticação em **Supabase > Authentication > Rate Limits**. O site também bloqueia localmente após 5 tentativas em 10 minutos.

Novos anúncios pagos são publicados automaticamente com status `active`. O administrador pode remover posteriormente anúncios que violem as regras da plataforma.

O processamento do pagamento é idempotente e transacional: webhook, retorno do navegador e recuperação automática podem confirmar a mesma cobrança sem criar anúncios duplicados. A Netlify executa `recover-pending-payments` a cada 15 minutos para recuperar pagamentos aprovados cujo webhook tenha falhado temporariamente.

Esta versão também restringe as colunas públicas do Supabase, impede alterações ocultas na estrutura de leilões, valida que mídias privadas do chat pertencem ao remetente e limita cada conta a 30 mensagens por minuto, 10 tentativas de publicação, 20 denúncias e 3 solicitações de verificação por dia. O frontend remove HTML perigoso, bloqueia URLs inseguras e usa uma Content Security Policy sem scripts inline.

As tentativas de login são limitadas localmente a 5 em 10 minutos. Configure também os limites reais em **Supabase > Authentication > Rate Limits**, pois somente o Supabase consegue aplicar o bloqueio antes da autenticação.

Cada cobrança valida:

- valor exato de R$ 10,00;
- moeda BRL;
- referência da publicação pendente;
- preferência criada para aquela publicação;
- conta proprietária ao confirmar pelo navegador.

## Papel da plataforma

O Equino Brasil atua somente como plataforma de anúncios e conexão entre vendedores e consumidores. A plataforma não vende, compra, inspeciona ou garante os animais anunciados. O vendedor responde pelas informações, propriedade, saúde, documentação e condições do animal. O comprador deve realizar visita presencial, avaliação veterinária e conferência documental antes de negociar.

As mídias do chat agora ficam no bucket privado `chat-media` e são abertas por links temporários somente para participantes da conversa.

## Criar a primeira conta administradora

Crie sua conta normalmente pelo site. Depois, no SQL Editor do Supabase, execute substituindo pelo seu e-mail:

```sql
update public.profiles
set role = 'admin'
where id = (select id from auth.users where email = 'SEU_EMAIL@EXEMPLO.COM');
```

Saia e entre novamente. No menu do perfil aparecerá **Gerenciar contas**, onde o administrador pode adicionar e excluir usuários. A chave `SUPABASE_SERVICE_ROLE_KEY` deve continuar somente nas variáveis da Netlify e nunca no `config.js`.

## Painel administrativo e moderação

Administradores também possuem o botão **Painel administrativo** no menu do perfil. Ele permite:

- analisar, resolver ou descartar denúncias;
- aprovar ou rejeitar verificações de criadores e haras;
- ativar, pausar ou rejeitar anúncios;
- bloquear contas temporariamente e remover bloqueios;
- conferir pagamentos recentes e pendentes;
- consultar o histórico de auditoria das ações administrativas.

O bloqueio impede novos logins pelo site, mensagens, lances, publicação, edição e exclusão de anúncios. Toda ação sensível passa pela função protegida `admin-moderation` da Netlify e é registrada em `admin_audit_logs`.

Para ativar essa versão, execute novamente todo o `supabase-schema.sql` e depois faça um novo deploy da pasta completa na Netlify.

## Notificações por e-mail e monitoramento

O site envia notificações transacionais para:

- novas mensagens no chat;
- publicação do anúncio após pagamento aprovado;
- cancelamento, estorno ou contestação de pagamento;
- decisões sobre denúncias e verificações;
- moderação de anúncios e bloqueios de conta.

Novas denúncias, solicitações de verificação e problemas operacionais também podem avisar o administrador. O painel administrativo mostra erros não resolvidos, pagamentos pendentes e o histórico de entregas de e-mail.

Para ativar os e-mails, crie uma conta no Resend, adicione e verifique um domínio de envio e cadastre na Netlify:

- `RESEND_API_KEY`: chave secreta criada no Resend;
- `NOTIFICATION_FROM_EMAIL`: remetente completo, por exemplo `Equino Brasil <avisos@updates.seudominio.com>`;
- `ADMIN_ALERT_EMAIL`: e-mail que receberá avisos administrativos.

Sem essas variáveis, o site continua funcionando e registra os e-mails como `skipped` no painel. Nunca coloque essas chaves no `config.js`.

A função `monitor-site-health` é executada a cada 6 horas e procura pagamentos presos, falhas de e-mail e erros operacionais não resolvidos. A função `recover-pending-payments` continua executando a cada 15 minutos.

Depois de configurar, execute novamente todo o `supabase-schema.sql` e faça um novo deploy da pasta completa na Netlify.

## Recuperação de senha

O botão **Recuperar senha** envia um link por e-mail. Ao abrir o link, o usuário volta ao site e cria uma nova senha.

No Supabase, abra **Authentication > URL Configuration** e configure:

- **Site URL**: endereço publicado do site, por exemplo `https://seu-site.netlify.app`
- **Redirect URLs**: adicione `https://seu-site.netlify.app/**`

Sem essa configuração, o Supabase pode recusar ou redirecionar incorretamente o link enviado por e-mail.

## Privacidade e exclusão de conta

No menu da conta, a opção **Privacidade e meus dados** permite ao usuário baixar uma cópia dos dados vinculados ao perfil e excluir permanentemente a própria conta. A exclusão remove anúncios, conversas, favoritos, lances e arquivos dos buckets. Cobranças já registradas permanecem anonimizadas para obrigações contábeis, e contas administradoras não podem ser excluídas por essa opção.

A exclusão é bloqueada enquanto houver pagamento pendente. Para ativar esse recurso, execute novamente todo o `supabase-schema.sql` antes do próximo deploy.

## Ajuda e solicitações de reembolso

O menu **Ajuda e solicitações** permite abrir protocolos técnicos, de conta ou privacidade. Em **Pagamentos e comprovantes**, cobranças aprovadas permitem solicitar análise de reembolso. O administrador acompanha e responde os protocolos pelo painel administrativo; abrir uma solicitação não garante aprovação automática do reembolso.

Antes do próximo deploy, siga `DEPLOY-CHECKLIST.md` para ativar o SQL e conferir as variáveis na ordem correta.
