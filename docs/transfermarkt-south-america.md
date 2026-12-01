# Importação por continente: América do Sul (2026)

Esta etapa generaliza o manifesto da importação ao vivo do Transfermarkt. O fluxo
brasileiro das Séries A/B/C/D continua sendo o padrão; o Editor oferece agora a
opção **América do Sul — clubes da API (2026)** em **Editor de universo → Dados e
importação → Consultar API**.

## O que muda em relação ao manifesto brasileiro

- `src/lib/importer/transfermarkt-regions.ts` concentra os manifestos. Os IDs
  foram descobertos em `/competitions/search/{país}` na instância fixa
  `https://transfermarkt-api-umber.vercel.app`, não inferidos por nome.
- A temporada de exibição continua **2026**. Cada competição resolve o ID da
  fonte em `/seasons` pelo nome; em 30/11/2026, "2026" corresponde ao ID `2025`
  nas competições listadas. Nunca usar o ano civil como ID da fonte.
- Copas e ligas do mesmo país compartilham clubes. O coletor deduplica por ID
  externo **antes** de consultar perfil/elenco, de modo que cada clube é baixado
  uma única vez e nenhum jogador aparece duplicado no snapshot.
- Clubes de outros países entram com `country` do manifesto (em pt-BR), sem
  `state` e com `division: "Sem divisão nacional"`. O nível usado no cálculo de
  força é um padrão explícito de simulação do manifesto, não um dado da fonte.
- `COLLECTION_VERSION` subiu para **3**: checkpoints antigos (versão 2), inclusive
  os preparados a partir de JSON, deixam de ser retomados automaticamente e são
  descartados por `Rodar`/`Nova coleta completa`. Um checkpoint só é retomado
  pela mesma região que o criou.
- Para a América do Sul, **histórico de títulos e contratos de empréstimo não
  são consultados** nesta etapa: são milhares de requisições adicionais. O fluxo
  brasileiro mantém os dois enriquecimentos. Essa diferença aparece na UI.

## Cobertura

| País | Competições |
| --- | --- |
| Argentina | ARG1, ARG2, ARCA |
| Bolívia | BO1A, BVC1 |
| Chile | CLPD, CL2B, CHI3, CH1C |
| Colômbia | COL1, CO22, COPO |
| Equador | EC1N, EC2L, ECUP |
| Paraguai | PR1A, PAR2, PYC1 |
| Peru | TDeA, PER2, PLI3 |
| Uruguai | URU1, URU2, URP1 |
| Venezuela | VZ1A, VN2A |

`VEC1` (Copa Venezuela) não tem temporada chamada 2026 na fonte e ficou fora do
manifesto. Nenhum ID foi acrescentado sem consulta real ao serviço.

## Operação e limites

1. Entre na conta, abra **Editor de universo → Dados e importação**, escolha a
   região e clique em **Consultar API** (retomada) ou **Nova coleta completa**.
2. A coleta exige a aba aberta, com progresso e pausa. Checkpoint por conta no
   IndexedDB, válido por 24 h; pausar não vira pendência de dados.
3. Apenas após validar todos os clubes/elencos, a aplicação pede confirmação e
   grava o catálogo local/IndexedDB/Supabase. Falha de nuvem aparece como
   sincronização pendente, nunca como sucesso remoto.
4. Carreiras em andamento não são alteradas: o `universeSnapshot` da carreira
   congela clubes e jogadores. Os novos clubes valem para carreiras criadas
   depois da aplicação.
5. O catálogo Sul-Americano é de **consulta/gestão**. A Central de Competições e
   o calendário seguem brasileiros; criar ligas jogáveis por país é etapa
   posterior e não é afirmado aqui.

## Resultado da coleta real (01/12/2026)

- 374 clubes e 10.597 jogadores aplicados ao catálogo, somados aos clubes
  brasileiros já existentes.
- 47 clubes ficaram de fora por não terem 11 jogadores na fonte; são
  majoritariamente amadores da Copa Ecuador, sem elenco publicado. Eles ficam
  registrados no checkpoint (`skipped`) em vez de bloquear a coleta inteira.
- Jogadores sem posição/idade em clubes estrangeiros são omitidos do elenco, sem
  descartar o clube. Clubes brasileiros continuam exigindo elenco completo.
- A fonte repete jogadores transferidos no meio da temporada em dois elencos;
  cada um fica apenas no clube atual informado por ela.
- Homônimos de países diferentes (por exemplo, CD Universidad Católica do Chile e
  do Equador) recebem o país no nome ao entrar no catálogo, pois a conta exige
  nome único por clube.

## Dados versus simulação

A fonte fornece identidade, idade/nascimento, nacionalidade, posição, camisa,
pé, contrato e valor em EUR quando disponíveis. Força/overall, salário em BRL,
valor de mercado convertido e nível do clube continuam sendo estimativas do
jogo, identificadas como tal. A licença MIT da API de acesso não concede direitos
sobre os dados do Transfermarkt; não contornar bloqueios ou CAPTCHA.

Validação automatizada: `src/lib/importer/transfermarkt-south-america.test.ts`
cobre manifesto, deduplicação, proveniência por país e incompatibilidade de
checkpoint entre regiões. A coleta real completa depende de sessão autenticada,
tempo de execução e disponibilidade da fonte; testes com fixtures não provam
que ela foi executada.
