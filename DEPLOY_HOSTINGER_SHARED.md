# Deploy Hostinger Compartilhada

## O que enviar

Envie o conteudo da pasta `public/` para a raiz publica do dominio na Hostinger, normalmente `public_html/`.

Arquivos principais:

- `index.html`
- `app.js`
- `style.css`
- `.htaccess`
- `api/config.php`
- `api/index.php`
- `api/config.example.php` (referencia)

## Estrutura final no servidor

```text
public_html/
  index.html
  app.js
  style.css
  .htaccess
  api/
    config.php
    config.example.php
    index.php
```

## Dominio

Se o dominio for `https://testecliente.site`, a aplicacao fica assim:

- site: `https://testecliente.site`
- health check: `https://testecliente.site/api/health`

## Testes rapidos

Abra no navegador:

- `https://testecliente.site/api/health`

Resposta esperada:

```json
{"ok":true,"runtime":"php"}
```

## Observacoes

- O frontend agora chama `/api/*` no mesmo dominio.
- A chave da EOSDA pode ser configurada sem editar arquivos:
  - crie um arquivo `eosda_api_key.txt` na pasta do dominio (um nivel acima de `public_html`) com apenas a chave dentro.
- Se a Hostinger estiver com `mod_rewrite` ativo, o `.htaccess` encaminha `/api/*` para `api/index.php`.
- Se algum endpoint falhar, verifique se a extensao `cURL` do PHP esta ativa no plano.
