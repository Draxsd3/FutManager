# Competições Sul-Americanas (exceto Brasil)

Documentação de referência para competições sul-americanas consideradas pelo FutManager. O Brasil já possui documentação própria em `docs/competições.md` e `docs/brazilian-calendar.md`.

## Escopo
- **Continentais:** CONMEBOL Libertadores, CONMEBOL Sudamericana, CONMEBOL Recopa.
- **Nacionais (manifesto de importação 2026):** ligas e copas das 9 federações CONMEBOL exceto Brasil, conforme `src/lib/importer/transfermarkt-regions.ts`.

## Status de implementação no jogo
- **Catálogo:** competições sul-americanas expostas no Centro de Competições quando existem clubes importados correspondentes.
- **Simulação:** as ligas/copes estrangeiras ainda não são totalmente simuladas na carreira como as competições brasileiras; a infraestrutura de calendário/torneio doméstico atual é Brasil-first. Os documentos aqui descrevem o formato alvo e servem de base para implementação incremental.
- **Continental:** Libertadores/Sudamericana/Recopa permanecem não jogáveis; vagas e troféus são referências/metadados.

## Convenção
- Um arquivo por competição.
- Cada arquivo inclui: identificação, formato de referência, desempate/vagas quando conhecidos, situação no jogo e fontes.
- Formatos mudam por temporada; validar regulamento oficial antes de implementar regras com efeito de simulação.
