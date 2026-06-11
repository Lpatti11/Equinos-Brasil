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

Novos anúncios pagos entram com status `pending_review`. Para aprovar manualmente:

```sql
update public.listings set status = 'active', rejection_reason = null where id = ID_DO_ANUNCIO;
```

Para rejeitar:

```sql
update public.listings set status = 'rejected', rejection_reason = 'Motivo da rejeição' where id = ID_DO_ANUNCIO;
```

As mídias do chat agora ficam no bucket privado `chat-media` e são abertas por links temporários somente para participantes da conversa.
