# CLAUDE.md: guia para agentes neste repositório

## Projeto
Núcleo ERP: ERP modular **instalável** (Tauri v2 + React na interface, Rust + SQLite no núcleo).
Sem servidor e com uma empresa por instalação (`docs/adr/0002-executavel-local.md`); internet só
para integrações opcionais, por chamadas de saída (`docs/adr/0003-integracoes-online.md`).
**Não mude a arquitetura sem perguntar ao usuário.** A documentação por tópico está em `docs/`
(estrutura, arquitetura, desenvolvimento, banco-de-dados, seguranca-e-permissoes, backup, distribuicao,
assinatura, roteiro).

## Fluxo de trabalho
- Desenvolvido em fases (`docs/roteiro.md`). Ao fim de cada fase: `make check` verde, atualizar
  `docs/` e este arquivo, depois parar e esperar "pode seguir".
- Commits pequenos em Conventional Commits (`feat(módulo): …`, `fix`, `test`, `build`, `docs`).
- Ferramentas locais: Rust (`~/.cargo/bin`, 1.91) e Node 18+. Não usa Docker.
  `make test` só precisa do Rust; `lint`/`dev`/`build` precisam das libs do WebKit.

## Regras do núcleo (`crates/nucleo-core`)
- Módulo novo: `src/modules/<m>/{models,repository,service}.rs` + `modules/mod.rs`; comandos em
  `apps/desktop/src-tauri/src/commands/<m>.rs`, registrados no `generate_handler!` de `src-tauri/src/lib.rs`.
- Regra de negócio só no service. O comando faz `core.require(Module::X, Action::Y)` e delega.
- Services devolvem `CoreError` (mensagem pt-BR para o usuário final), validam com `Validator`
  (chave = caminho do campo, ex.: `owner.email`) e fazem `tx.commit()` no fim.
- Toda tabela de negócio: id UUID v7 (`db::new_id`), `branch_id`, `device_id`, `created_at`,
  `updated_at`, `deleted_at`, mais os triggers `_cl_insert`, `_cl_update` e `_no_delete`
  (`tests/foundation.rs` cobra isso). Migrações SQL à mão em `migrations/NNNN_*.sql`; nunca editar uma publicada.
- Escrita relevante → `audit::record` ou `audit::record_changes`. Campos sensíveis levam `#[serde(skip_serializing)]`.
- Dinheiro: `INTEGER` em centavos no banco e `rust_decimal` no domínio. Nunca float.
- Novo módulo de permissão: `Module` (+`ALL`, `as_str`) e `granted()` em `src/permissions.rs`;
  no front, `Module` em `services/types.ts`.
- Testes em `tests/` com `common::{onboarded, create_member, login_as}`: regras, permissão por papel e auditoria.

## Regras do frontend (`apps/desktop/src`)
- `services/api.ts`: `call<T>(comando, args)` sobre `invoke` e `ApiError {code, message, fields}`.
- Listas usam `components/DataGrid.tsx` (edição na célula, ordenação, totais, exportar .xlsx).
  Comandos tipados em `services/endpoints.ts`, tipos em `services/types.ts`. Argumentos em snake_case.
- `useAuth()` (`status`: loading/setup/anonymous/authenticated, `me`, `can`); rotas com
  `RequireAuth` / `RequirePermission` em `App.tsx` (HashRouter).
- Tema: `applyBranding()` define `--brand`, `--brand-ink`, `--brand-deep` e `--brand-deep-ink`. Não fixe cores de marca.
- Textos em pt-BR, voltados ao usuário final (sem jargão técnico), sempre dentro de `t("…")`
  (`src/i18n`), com a tradução em `i18n/en.ts` e `i18n/es.ts` (o `npm run lint` cobra). Mensagens
  do núcleo seguem em pt-BR e são traduzidas na interface por `tMsg` (chave com `{a}` no lugar
  das partes variáveis). Idioma por pessoa (`users.language`); R$ e datas sempre no formato BR.

## Ambiente
- `make install` / `test` / `lint` / `check` / `seed` / `reset-data` / `dev` / `build`.
- Dados de dev em `.dev-data/` (`NUCLEO_DATA_DIR`). Seed: senha `nucleo123` (dono@paodourado.com.br, …).
- Instaladores: CI (`.github/workflows/ci.yml`): Windows (windows-latest) e Linux (ubuntu-22.04); release junta os dois.

## Estado
- **Fase 1b (fundação local)**: núcleo, comandos, frontend e CI prontos; `make check` verde e o app
  abre no WSL (`make dev`).
- Pendente: roteiro manual completo na interface; primeiro instalador pelo CI (requer push).
- **Fase 2 (comercial)**: produtos/estoque, clientes, vendas, relatórios, grade tipo planilha e
  Excel prontos e testados; aguardando validação do usuário na interface.
- Dinheiro em centavos e quantidades em milésimos no banco; `Decimal` (texto) na API (`src/money.rs`).
- Gráficos: seguir a skill dataviz (série única, rampa sequencial validada, tabela junto).
- **Fase 3 (design)**: tokens claro/escuro, ícones (lucide-react), animações com reduzir-movimento,
  Início como painel, comparação de períodos, imprimir/PDF; aguardando validação.
- **Planos: tudo liberado hoje.** `src/plans.rs` define Gratuito/Starter/Platinum/Infinite; recurso
  novo da tabela de `docs/assinatura.md` ganha `// PLANO:` e, se couber, `plans::ensure_within`.
- Roteiro aprovado: Financeiro → Ordens de serviço → NFS-e (Emissor Nacional, A1) → Planos/cobrança.
- **Fase 4 (financeiro)**: pronta e testada; vendas alimentam o financeiro (à vista → conta padrão,
  fiado → a receber). DRE por competência: compra de mercadoria é informativa (o custo entra pelo CMV).
  SQL: não misture `?` e `?N` na mesma consulta (desloca as posições no SQLite).
- **Fase 5 (ordens de serviço)**: pronta e testada; quadro + lista, itens (serviço = produto sem
  estoque), linha do tempo só de inclusão, faturar = `sales::service::create_in` na mesma transação.
- **Fase 6 (integrações online, ADR 0003)**: o app usa internet mas funciona sem ela. **6a pronta**
  (aguardando validação): `modules/integrations` com `Provider` (info/check/run/on_done), fila
  `integration_jobs` (`service::enqueue` na transação de quem chama; `tick` a cada 15 s no
  `src-tauri/src/lib.rs`), credenciais cifradas por `secrets::Vault` (chave `integracoes.key` fora do
  banco/backup; nunca na auditoria nem na interface), tela `/integracoes`. Próximas: 6d marketplaces,
  depois 6c NFS-e (pesquisar cada API antes). Só chamadas de saída; webhook exigiria novo ADR.
  **6b-0 pronta**: `Field::{text,secret,file}`, `Call::set_secrets` (token renovado), `Outcome::Wait{payload}`,
  `run_job`, `Http::with_pkcs12` (mTLS), OAuth via `docs/oauth/` + `integrations_authorize`, Simulador
  (`providers/simulador.rs`, só teste). Provedores novos em `providers/` + `register_builtin`.
  Ordem aprovada: 6b PIX (Mercado Pago, Asaas, Efí) → 6d (Mercado Livre, Nuvemshop, Shopee, Amazon)
  → 6c NFS-e. Guia: `docs/contas-de-teste.md`.
  Testes de integração usam provedor falso, sem rede.
  **6b PIX pronta** (aguardando validação): `modules/pix` (`pix_charges`, contrato `pix.create/poll/cancel`
  em `pix/mod.rs`, efeito local chamado pela fila para todo `pix.*`), provedores `mercadopago`, `asaas`,
  `efi` (+ `providers/pix_common.rs`). Venda Pix com `pix_provider` vira a receber; baixa automática
  via `finance::receive_automatically`. QR em SVG no núcleo (crate `qrcode`); tela `PixPanel`.
- **Ajustes pós-6b** (aguardando validação): aviso global de PIX pago (`PixPaidAlert`, comando
  `pix_paid_since`), campo `Field::duration` (segundos/minutos) no Simulador, importação de vendas
  (`spreadsheet/sales_import.rs`, cada venda num SAVEPOINT, marca "Importada (ref. X)" evita
  duplicar), idiomas pt-BR/en/es (migração 0008). Importar pessoas (`people_import.rs`, senha
  provisória única) e clientes (`customers_import.rs`); `users.must_change_password` (migração
  0009) bloqueia o app até a troca (`ForcedPasswordChange` em `RequireAuth`). Venda importada
  aceita vendedor desativado (`sales::create_with(.., historical)`). PDFs: `components/PrintDoc`
  (`DocBand`/`DocSection`/`DocFoot`, cores da marca) e `AnalysisPrint` (análise geral dos
  relatórios: o que mais sai, o que repor, parados no estoque). Financeiro → Contabilidade
  (`finance/Accounting.tsx`): pacote do período para o contador em PDF e Excel (uma aba por
  tópico), montado na tela a partir dos comandos financeiros que já existem.
- Página `/planos`, lembrete a cada 5 min (`PlansNudge`, dono/admin) e tutorial por papel (`Tour`):
  ao criar telas novas, acrescente o passo correspondente em `stepsFor()` do `Tour.tsx`.
- Release automática: push na `main` com `feat`/`fix` desde a última tag `vX.Y.Z` → o CI calcula a
  versão (`scripts/next-version.sh`), grava (`scripts/set-version.mjs`), gera Windows/Linux e publica
  a release (cria a tag). Não criar tags à mão; `make next-version` mostra a próxima (`docs/executar.md`).
- README é vitrine (propósito, banners SVG animados em `docs/assets/`, download); instruções de
  execução/instalação/atualização vão em `docs/executar.md`. O CI gera Windows e Linux com nomes
  fixos (`NucleoERP-Windows-Instalador.exe`, `NucleoERP-Linux.AppImage`/`.deb`/`.rpm`) para os
  links `releases/latest/download/…`; não renomeie sem atualizar README e docs.
- Cores: só variáveis CSS de `styles.css` (há modo escuro); nada de hex em componentes.
- O código SaaS antigo (FastAPI/Postgres) está na tag `v0.1-saas`.
