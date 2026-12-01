/**
 * Manifestos de coleta da API do Transfermarkt por continente.
 *
 * Os IDs abaixo foram descobertos em `/competitions/search/{pais}` na instância
 * fixa usada pelo jogo, não inventados por semelhança de nome. A temporada de
 * referência é sempre 2026 (o ID da fonte é resolvido em `/seasons`).
 *
 * Competições de um mesmo país podem compartilhar clubes (copas e ligas, ou
 * Apertura/Clausura). O coletor deduplica por ID externo antes de consultar
 * perfil/elenco, de modo que cada clube seja baixado uma única vez.
 */

export type ImportRegionId = "brazil" | "south-america";

export type ImportCompetition = {
  id: string;
  name: string;
  /** País gravado no catálogo do jogo (rotulo em pt-BR). */
  country: string;
  /** Nomes aceitos na resposta da fonte. */
  sourceCountryNames: readonly string[];
  /** Divisão do catálogo. Clubes estrangeiros entram sem divisão nacional até as ligas serem remodeladas. */
  division: "Série A" | "Série B" | "Série C" | "Série D" | "Sem divisão nacional";
  /** Número de participantes anunciado pela busca da fonte (usado apenas no manifesto brasileiro). */
  expected: number;
  /** Nível de simulação para clubes novos; não é um dado da fonte. */
  level: number;
};

const brazil = (id: string, name: string, division: ImportCompetition["division"], expected: number, level: number): ImportCompetition => ({
  id, name, country: "Brasil", sourceCountryNames: ["Brazil", "Brasil"], division, expected, level,
});
const southAmerican = (id: string, name: string, country: string, sourceCountryName: string, expected: number, level: number): ImportCompetition => ({
  id, name, country, sourceCountryNames: [sourceCountryName], division: "Sem divisão nacional", expected, level,
});

export const brazil2026Competitions: readonly ImportCompetition[] = [
  brazil("BRA1", "Campeonato Brasileiro Série A", "Série A", 20, 16),
  brazil("BRA2", "Campeonato Brasileiro Série B", "Série B", 20, 12),
  brazil("BRA3", "Campeonato Brasileiro Série C", "Série C", 20, 8),
  brazil("BRA4", "Campeonato Brasileiro Série D", "Série D", 96, 5),
];

/** 10 federações da CONMEBOL, com ligas e copas principais de 2026. */
export const southAmerica2026Competitions: readonly ImportCompetition[] = [
  southAmerican("ARG1", "Torneo Apertura", "Argentina", "Argentina", 30, 14),
  southAmerican("ARG2", "Primera Nacional", "Argentina", "Argentina", 36, 8),
  southAmerican("ARCA", "Copa Argentina", "Argentina", "Argentina", 64, 7),
  southAmerican("BO1A", "División Profesional", "Bolívia", "Bolivia", 16, 12),
  southAmerican("BVC1", "Copa Bolivia", "Bolívia", "Bolivia", 16, 7),
  southAmerican("CLPD", "Liga de Primera", "Chile", "Chile", 16, 13),
  southAmerican("CL2B", "Liga de Ascenso", "Chile", "Chile", 16, 8),
  southAmerican("CHI3", "Segunda División Profesional", "Chile", "Chile", 14, 6),
  southAmerican("CH1C", "Copa Chile", "Chile", "Chile", 32, 7),
  southAmerican("COL1", "Liga Dimayor Finalización", "Colômbia", "Colombia", 20, 13),
  southAmerican("CO22", "Torneo DIMAYOR II", "Colômbia", "Colombia", 16, 8),
  southAmerican("COPO", "Copa Colombia", "Colômbia", "Colombia", 36, 7),
  southAmerican("EC1N", "LigaPro Serie A", "Ecuador", "Ecuador", 16, 13),
  southAmerican("EC2L", "Liga Pro Serie B", "Ecuador", "Ecuador", 12, 8),
  southAmerican("ECUP", "Copa Ecuador", "Ecuador", "Ecuador", 51, 7),
  southAmerican("PR1A", "Primera División Apertura", "Paraguai", "Paraguay", 12, 13),
  southAmerican("PAR2", "División Intermedia", "Paraguai", "Paraguay", 16, 8),
  southAmerican("PYC1", "Copa Paraguay", "Paraguai", "Paraguay", 32, 7),
  southAmerican("TDeA", "Liga 1 Apertura", "Peru", "Peru", 18, 13),
  southAmerican("PER2", "Liga 2", "Peru", "Peru", 18, 8),
  southAmerican("PLI3", "Liga 3", "Peru", "Peru", 37, 6),
  southAmerican("URU1", "Liga AUF Apertura", "Uruguai", "Uruguay", 16, 13),
  southAmerican("URU2", "Segunda División - Fase Regular", "Uruguai", "Uruguay", 14, 8),
  southAmerican("URP1", "Copa AUF Uruguay", "Uruguai", "Uruguay", 44, 7),
  southAmerican("VZ1A", "Liga FUTVE Apertura", "Venezuela", "Venezuela", 14, 12),
  southAmerican("VN2A", "Liga FUTVE 2", "Venezuela", "Venezuela", 17, 7),
];

export const importRegions: Record<ImportRegionId, { label: string; description: string; competitions: readonly ImportCompetition[]; strictMemberCounts: boolean }> = {
  brazil: {
    label: "Brasil — Séries A/B/C/D (2026)",
    description: "156 clubes das quatro divisões nacionais, com contagem exata de participantes.",
    competitions: brazil2026Competitions,
    strictMemberCounts: true,
  },
  "south-america": {
    label: "América do Sul — clubes da API (2026)",
    description: "Clubes das 9 federações da CONMEBOL (exceto Brasil, já cadastrado). Copas e ligas se sobrepõem: cada clube é coletado uma vez. Pode levar horas com a aba aberta.",
    competitions: southAmerica2026Competitions,
    strictMemberCounts: false,
  },
};

export const importRegionIds = Object.keys(importRegions) as ImportRegionId[];
export const allCompetitionIds = [...new Set(Object.values(importRegions).flatMap(region => region.competitions.map(competition => competition.id)))] as [string, ...string[]];
export const allSourceCountryNames = [...new Set(Object.values(importRegions).flatMap(region => region.competitions.flatMap(competition => competition.sourceCountryNames)))];

export function competitionFor(region: ImportRegionId, id: string): ImportCompetition | undefined {
  return importRegions[region].competitions.find(competition => competition.id === id);
}

export function regionForCompetition(id: string): ImportRegionId {
  return brazil2026Competitions.some(competition => competition.id === id) ? "brazil" : "south-america";
}
