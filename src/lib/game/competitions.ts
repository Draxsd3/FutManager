import { resolveRegisteredClub, STATE_FORMATS_2026 } from "./tournament-formats";
import type { EditorDatabase } from "./editor-data";
import { southAmerica2026Competitions } from "../importer/transfermarkt-regions";
import { deriveContinentalQualification } from "./continental";
import { getSaCompetitionFormat } from "./sa-formats";

export type CompetitionCategory =
  "national" | "state" | "regional" | "international";
export type CompetitionEntry = {
  id: string;
  name: string;
  category: CompetitionCategory;
  location: string;
  format: string;
  clubs: string[];
  division?: string;
};
export const competitionCategories: {
  id: CompetitionCategory;
  label: string;
}[] = [
  { id: "national", label: "Nacional" },
  { id: "state", label: "Estadual" },
  { id: "regional", label: "Regional" },
  { id: "international", label: "Internacional" },
];
export const brazilianStates = [
  "Acre",
  "Alagoas",
  "Amapá",
  "Amazonas",
  "Bahia",
  "Ceará",
  "Distrito Federal",
  "Espírito Santo",
  "Goiás",
  "Maranhão",
  "Mato Grosso",
  "Mato Grosso do Sul",
  "Minas Gerais",
  "Pará",
  "Paraíba",
  "Paraná",
  "Pernambuco",
  "Piauí",
  "Rio de Janeiro",
  "Rio Grande do Norte",
  "Rio Grande do Sul",
  "Rondônia",
  "Roraima",
  "Santa Catarina",
  "São Paulo",
  "Sergipe",
  "Tocantins",
];
const stateNames: Record<string, string> = {
  Acre: "Campeonato Acreano",
  Alagoas: "Campeonato Alagoano",
  Amapá: "Campeonato Amapaense",
  Amazonas: "Campeonato Amazonense",
  "Distrito Federal": "Campeonato Brasiliense",
  "Espírito Santo": "Campeonato Capixaba",
  Goiás: "Campeonato Goiano",
  Maranhão: "Campeonato Maranhense",
  "Mato Grosso": "Campeonato Mato-Grossense",
  "Mato Grosso do Sul": "Campeonato Sul-Mato-Grossense",
  Pará: "Campeonato Paraense",
  Paraíba: "Campeonato Paraibano",
  Piauí: "Campeonato Piauiense",
  "Rio Grande do Norte": "Campeonato Potiguar",
  Rondônia: "Campeonato Rondoniense",
  Roraima: "Campeonato Roraimense",
  Sergipe: "Campeonato Sergipano",
  Tocantins: "Campeonato Tocantinense",

  "São Paulo": "Campeonato Paulista",
  "Rio de Janeiro": "Campeonato Carioca",
  "Minas Gerais": "Campeonato Mineiro",
  "Rio Grande do Sul": "Campeonato Gaúcho",
  Bahia: "Campeonato Baiano",
  Paraná: "Campeonato Paranaense",
  "Santa Catarina": "Campeonato Catarinense",
  Pernambuco: "Campeonato Pernambucano",
  Ceará: "Campeonato Cearense",
};

/** Catalog metadata is separate from tournament registrations and actual career results. */
export function buildCompetitionCatalog(
  database: EditorDatabase,
): CompetitionEntry[] {
  const national: CompetitionEntry[] = ["Série A", "Série B", "Série C", "Série D"].map((division) => ({
    id: `league:Brasil:${division}`,
    name: `Brasileirão · ${division}`,
    category: "national",
    location: "Brasil",
    division,
    format: division === "Série A" || division === "Série B" ? "Liga" : division === "Série D" ? "16 grupos de 6 · turno e returno · mata-mata · 6 acessos" : "Fases e grupos a cadastrar",
    clubs: database.clubs
      .filter((club) => club.country === "Brasil" && club.division === division)
      .map((club) => club.name),
  }));
  const extra: [CompetitionCategory, string, string, string][] = [
    ["national", "Copa do Brasil", "Brasil", "Mata-mata"],
    ["regional", "Copa do Nordeste", "Nordeste", "Formato a cadastrar"],
    ["regional", "Copa Verde", "Brasil", "Formato a cadastrar"],
  ];
  const brazilianClubs = database.clubs.filter((club) => club.country.toLocaleLowerCase("pt-BR") === "brasil");
  const stateByName: Record<string, string> = {
    Flamengo: "Rio de Janeiro", Botafogo: "Rio de Janeiro",
    Palmeiras: "São Paulo", Corinthians: "São Paulo", Santos: "São Paulo",
    "Ferroviária": "São Paulo", Cruzeiro: "Minas Gerais", Grêmio: "Rio Grande do Sul",
    Bahia: "Bahia", Remo: "Pará", "Náutico": "Pernambuco", Guarani: "São Paulo",
    CSA: "Alagoas", Caxias: "Rio Grande do Sul", Brasiliense: "Distrito Federal", Anápolis: "Goiás",
  };

  const southAmericanClubs = database.clubs.filter((club) => club.country.toLocaleLowerCase("pt-BR") !== "brasil");
  const southAmericanCompetitions: CompetitionEntry[] = southAmerica2026Competitions.map((comp) => {
    const clubsInCompetition = southAmericanClubs.filter((club) =>
      club.sourceCompetitionId ? club.sourceCompetitionId === comp.id : club.country === comp.country,
    );
    const saFormat = getSaCompetitionFormat(comp.id);
    const formatLabel = saFormat
      ? `${saFormat.description} · ${clubsInCompetition.length} clubes cadastrados · referência 2026`
      : `Referência 2026 · ${clubsInCompetition.length} clubes cadastrados · ${comp.type === "cup" ? "copa" : `nível ${comp.tier}`} · simulação simplificada`;
    return {
      id: `national:${comp.country}:${comp.id}`,
      name: comp.name,
      category: "national" as const,
      location: comp.country,
      division: comp.division === "Sem divisão nacional" ? undefined : comp.division,
      format: formatLabel,
      clubs: clubsInCompetition.map((club) => club.name),
    };
  });

  let continentalClubs: { libertadores: string[]; sudamericana: string[]; recopa: string[] } = { libertadores: [], sudamericana: [], recopa: [] };
  try {
    const q = deriveContinentalQualification(database, 2026);
    const nameOf = (id: string) => database.clubs.find((c) => c.id === id)?.name ?? id;
    continentalClubs = {
      libertadores: q.libertadores.map(nameOf),
      sudamericana: q.sudamericana.map(nameOf),
      recopa: (q.recopa ? [q.recopa.libertadoresWinnerId, q.recopa.sudamericanaWinnerId] : []).map(nameOf),
    };
  } catch { /* catalog should still render */ }

  const continental: CompetitionEntry[] = [
    {
      id: "international:CONMEBOL Libertadores",
      name: "CONMEBOL Libertadores",
      category: "international",
      location: "América do Sul",
      format: "8 grupos de 4 · turno e returno · mata-mata ida e volta · final jogo único · referência 2026 simplificada",
      clubs: continentalClubs.libertadores,
    },
    {
      id: "international:CONMEBOL Sul-Americana",
      name: "CONMEBOL Sudamericana",
      category: "international",
      location: "América do Sul",
      format: "8 grupos de 4 · turno e returno · mata-mata ida e volta · final jogo único · referência 2026 simplificada",
      clubs: continentalClubs.sudamericana,
    },
    {
      id: "international:Recopa Sul-Americana",
      name: "Recopa Sudamericana",
      category: "international",
      location: "América do Sul",
      format: "Campeão da Libertadores x Campeão da Sudamericana · ida e volta · referência",
      clubs: continentalClubs.recopa,
    },
  ];

  return [
    ...national,
    ...extra.map(([category, name, location, format]) => ({
      id: `${category}:${name}`,
      name,
      category,
      location,
      format: name === "Copa do Brasil" ? `Mata-mata · ${brazilianClubs.length} clubes cadastrados` : format,
      clubs: name === "Copa do Brasil" ? brazilianClubs.map((club) => club.name) : [],
    })),
    ...brazilianStates.map((state) => {
      const eligible = brazilianClubs.filter((club) => (club.state ?? stateByName[club.name]) === state);
      const rules = STATE_FORMATS_2026[state];
      const participants = rules ? rules.groups.flat().flatMap(name => { const club = resolveRegisteredClub(eligible, name); return club ? [club] : []; }) : eligible;
      return {
        id: `state:${state}`,
        name: stateNames[state] ?? `Campeonato Estadual · ${state}`,
        category: "state" as const,
        location: state,
        format: rules?.description ?? (participants.length >= 2 ? `Formato simplificado · ${participants.length} clubes cadastrados` : "Sem participantes suficientes cadastrados"),
        clubs: participants.map((club) => club.name),
      };
    }),
    ...southAmericanCompetitions,
    ...continental,
  ];
}
