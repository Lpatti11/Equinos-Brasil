# Checklist do próximo deploy

Use esta ordem quando os créditos da Netlify voltarem. O objetivo é fazer apenas um deploy de produção.

## 1. Supabase

1. Abra o SQL Editor do projeto correto.
2. Execute todo o arquivo `supabase-schema.sql`.
3. Confirme que as tabelas `support_requests`, `notification_deliveries` e `operational_logs` existem.
4. Confirme que os buckets `listing-images` e `chat-media` existem.
5. Em Authentication > URL Configuration, confira a URL publicada do site e o redirecionamento `https://SEU-SITE.netlify.app/**`.

## 2. Variáveis da Netlify

Confira estas variáveis usando **Same value for all deploy contexts**:

- `SUPABASE_URL`: Project URL completa do Supabase.
- `SUPABASE_SERVICE_ROLE_KEY`: chave secreta/service role do mesmo projeto Supabase.
- `MERCADO_PAGO_ACCESS_TOKEN`: Access Token de produção.
- `MERCADO_PAGO_WEBHOOK_SECRET`: assinatura secreta do webhook de produção.
- `RESEND_API_KEY`: chave secreta do Resend, normalmente iniciada por `re_`.
- `NOTIFICATION_FROM_EMAIL`: remetente de domínio verificado, por exemplo `Equino Brasil <avisos@seudominio.com.br>`.
- `ADMIN_ALERT_EMAIL`: e-mail que receberá alertas administrativos.

Nunca coloque chaves secretas no `config.js`.

## 3. Serviços externos

1. No Mercado Pago, confirme que o webhook de produção aponta para `https://SEU-SITE.netlify.app/.netlify/functions/mercadopago-webhook`.
2. No Resend, confirme que o domínio usado em `NOTIFICATION_FROM_EMAIL` está verificado.

## 4. Deploy

1. Envie a pasta completa `Site C` para a Netlify uma única vez.
2. Aguarde o deploy terminar antes de testar.
3. Não faça outro deploy para corrigir configuração: ajuste primeiro Supabase, Mercado Pago, Resend ou variáveis da Netlify.

## 5. Teste rápido após publicar

1. Abra o site em janela anônima e confirme que começa deslogado.
2. Entre em uma conta comum e teste favoritos, chat, central de ajuda e exportação de dados.
3. Faça uma publicação real de R$ 10 e confirme anúncio, comprovante e notificação.
4. Envie uma mensagem entre duas contas e confira recebimento, resposta e indicador de não lida.
5. Abra uma solicitação de suporte e confira o protocolo no painel administrativo.
6. Confira pagamentos, solicitações, erros operacionais e e-mails no painel administrativo.
7. Não teste **Excluir minha conta** usando a conta administradora principal.
