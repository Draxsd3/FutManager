import { cleanForeignClubName, isBrazilianClub } from "./club-name";
import { reconcileEditorDatabase } from "./club-reconciliation";
import type { HistoricalHonour } from "./honours";
import { isLoanAtClub, type LoanContract } from "./loans";
import { clubThemes, clubs, squad, type DivisionKey, type Player, type PositionCode } from "./mock-data";
import type { ManualPosition, PlayerCareerRecord } from "./career";

export type TransfermarktOrigin = {
  honours?: HistoricalHonour[];
  loan?: LoanContract;
  manualCorrection?: { fields: string[]; correctedAt: string };
  id: string; collectedAt: string; season: string;
  /** Transfermarkt competition ID that established this club in the catalog. */
  sourceCompetitionId?: string;
  cupCompetitionIds?: string[];
  marketValueFxVersion?: string;
  marketValueEur?: number | null; dateOfBirth?: string | null;
  photoUrl?: string;
  modelVersion?: string; estimatedFields?: string[];
};
export type EditorClub = {
  honours?: HistoricalHonour[];
  transfermarkt?: TransfermarktOrigin;
  /** Real source competition from import manifests; drives foreign season grouping. */
  sourceCompetitionId?: string;
  /** Real tier within the source competition (1 = top league). Cups use 0. */
  sourceCompetitionTier?: number;
  id: string;
  name: string;
  shortName: string;
  division: DivisionKey;
  /** State used to register the club in the corresponding estadual tournament. */
  state?: string;
  foundedYear: number;
  primaryColor: string;
  secondaryColor: string;
  stadiumName: string;
  stadiumCapacity: number;
  country: string;
  level: number;
  coachName: string;
  kitStyle: "lisa" | "listrada" | "faixa";
};

export type EditorPlayerMarketStatus = "normal" | "sale" | "loan";

export type EditorPlayer = {
  condition?: import("./simulation/players").PlayerCondition;
  registrationStatus?: "registered" | "pending";
  /** Source-supplied nationalities; never infer from the club country. */
  nationalities?: string[];
  loan?: LoanContract;
  transfermarkt?: TransfermarktOrigin;
  id: string;
  marketStatus: EditorPlayerMarketStatus;
  clubId: string;
  name: string;
  shirtNumber: number;
  primaryPosition: PositionCode;
  secondaryPosition: PositionCode | null;
  overall: number;
  age: number;
  preferredFoot: "E" | "D" | "A";
  starRating: number;
  qualityPrimary: string;
  qualitySecondary: string;
  energy: number;
  salaryMonthlyBrl: number;
  marketValueBrl: number;
  goals: number;
  assists: number;
  ownGoals: number;
  averageRating: number | null;
  contractEndsOn: string;
};

export type EditorDatabase = {
  clubs: EditorClub[];
  players: EditorPlayer[];
};

// Technical guard for complete source rosters, not a 35-player competition registration list.
export const MAX_CLUB_SQUAD_SIZE = 200;

export function enforceEditorSquadLimit(players: EditorPlayer[]) {
  const counts = new Map<string, number>();
  return players.filter((player) => {
    const count = counts.get(player.clubId) ?? 0;
    if (count >= MAX_CLUB_SQUAD_SIZE) return false;
    counts.set(player.clubId, count + 1);
    return true;
  });
}

export type CareerSave = {
  /** Opaque cloud CAS lineage, never a game rule or credential. */
  syncToken?: string;
  /** Absent on careers retired by the CBF calendar reset. */
  careerRuleset?: string;
  progress?: import("./progress").CareerProgress;
  id: string;
  name: string;
  managerName: string;
  clubId: string;
  clubName: string;
  division: DivisionKey;
  round: number;
  budget: number;
  inGameDate: string;
  updatedAt: string;
  playerCareers?: Record<number, PlayerCareerRecord>;
  manualPositions?: Record<number, ManualPosition>;
};

const stadiums: Record<string, [string, number]> = {
  Flamengo: ["Maracanã", 78838],
  Palmeiras: ["Allianz Parque", 43713],
  Corinthians: ["Neo Química Arena", 49205],
  Botafogo: ["Nilton Santos", 44661],
  Santos: ["Vila Belmiro", 16068],
  Cruzeiro: ["Mineirão", 61846],
  Grêmio: ["Arena do Grêmio", 55662],
  Bahia: ["Arena Fonte Nova", 47907],
  Remo: ["Mangueirão", 45500],
  "Náutico": ["Aflitos", 19300],
  Guarani: ["Brinco de Ouro", 29130],
  CSA: ["Rei Pelé", 17500],
  "Ferroviária": ["Fonte Luminosa", 20000],
  Caxias: ["Centenário", 22132],
  Brasiliense: ["Boca do Jacaré", 27000],
  Anápolis: ["Jonas Duarte", 20000],
};

const clubStates: Record<string, string> = {
  Flamengo: "Rio de Janeiro", Botafogo: "Rio de Janeiro",
  Palmeiras: "São Paulo", Corinthians: "São Paulo", Santos: "São Paulo",
  "Ferroviária": "São Paulo", Cruzeiro: "Minas Gerais", Grêmio: "Rio Grande do Sul",
  Bahia: "Bahia", Remo: "Pará", "Náutico": "Pernambuco", Guarani: "São Paulo",
  CSA: "Alagoas", Caxias: "Rio Grande do Sul", Brasiliense: "Distrito Federal", Anápolis: "Goiás",
};


const reserveNames = [
  "Caio Souza", "Murilo Alves", "Rafael Lima", "Bruno Santos", "João Vitor",
  "Lucas Freitas", "Matheus Rocha", "André Luiz", "Felipe Nunes", "Diego Costa",
  "Thiago Martins", "Gabriel Silva", "Renato Oliveira", "Paulo Henrique",
  "Vinícius Melo", "Eduardo Ramos", "Gustavo Pereira", "Henrique Dias", "Igor Gomes",
];

function id() {
  return crypto.randomUUID();
}

export function createDefaultDatabase(): EditorDatabase {
  const editorClubs: EditorClub[] = [];
  const editorPlayers: EditorPlayer[] = [];

  (Object.entries(clubs) as [DivisionKey, readonly string[]][]).forEach(([division, names]) => {
    names.forEach((name, clubIndex) => {
      const theme = clubThemes[name];
      const clubId = id();
      const stadium = stadiums[name] ?? ["Estádio Municipal", 15000];
      editorClubs.push({
        id: clubId,
        name,
        shortName: theme?.short ?? name.slice(0, 3).toUpperCase(),
        division,
        state: clubStates[name],
        foundedYear: 1900 + clubIndex * 3,
        primaryColor: theme?.primary ?? "#08783e",
        secondaryColor: theme?.secondary ?? "#ffffff",
        stadiumName: stadium[0],
        stadiumCapacity: stadium[1],
        country: "Brasil",
        level: Math.max(1, 16 - Object.keys(clubs).indexOf(division) * 3 - clubIndex),
        coachName: "Técnico interino",
        kitStyle: clubIndex % 3 === 0 ? "listrada" : clubIndex % 3 === 1 ? "faixa" : "lisa",
      });

      squad.forEach((base, playerIndex) => {
        editorPlayers.push({
          id: id(),
          clubId,
          name: name === "Flamengo" ? base.name : reserveNames[(playerIndex + clubIndex * 3) % reserveNames.length],
          shirtNumber: playerIndex + 1,
          primaryPosition: base.position,
          secondaryPosition: base.position === "G" ? null : base.position === "L" ? "Z" : base.position === "Z" ? "L" : base.position === "M" ? "A" : "M",
          overall: Math.max(58, base.overall - clubIndex),
          age: base.age,
          preferredFoot: base.foot,
          starRating: base.overall >= 82 ? 4 : base.overall >= 76 ? 3 : 2,
          qualityPrimary: base.traits.split("/")[0] ?? "Passe",
          qualitySecondary: base.traits.split("/")[1] ?? "Marcação",
          energy: base.energy,
          salaryMonthlyBrl: base.salary * 1000,
          marketValueBrl: base.marketValue * 1_000_000,
          goals: base.goals,
          assists: base.assists,
          ownGoals: base.ownGoals,
          averageRating: base.avgRating,
          contractEndsOn: "2027-12-31",
          marketStatus: playerIndex === squad.length - 2 ? "sale" : playerIndex === squad.length - 1 ? "loan" : "normal",
        });
      });
    });
  });

  return { clubs: editorClubs, players: editorPlayers };
}

/** O banco exige short_name entre 2 e 8 caracteres; clubes de uma palavra podem chegar só com a inicial. */
export function repairClubShortName(name: string, shortName?: string) {
  const value = (shortName ?? "").trim();
  if (value.length >= 2 && value.length <= 8) return value;
  const initials = name.split(/\s+/).filter(word => /^\p{L}/u.test(word)).map(word => word[0]).join("").slice(0, 3).toUpperCase();
  if (initials.length >= 2) return initials;
  const letters = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 3).toUpperCase();
  return (letters || "TM").padEnd(2, "M");
}

/** O banco guarda nome único por conta; clubes homônimos de países diferentes recebem o país no nome. */
export function disambiguateClubNames(clubs: EditorClub[]): EditorClub[] {
  const taken = new Set<string>();
  return clubs.map((club) => {
    const base = club.name.trim();
    let name = base;
    if (taken.has(name.toLowerCase())) {
      const suffix = club.country?.trim() || club.shortName?.trim() || "clube";
      name = `${base} (${suffix})`;
      for (let attempt = 2; taken.has(name.toLowerCase()); attempt++) name = `${base} (${suffix} ${attempt})`;
    }
    taken.add(name.toLowerCase());
    return name === club.name ? club : { ...club, name };
  });
}

export function upgradeEditorDatabase(rawDatabase: EditorDatabase): EditorDatabase {
  const { database } = reconcileEditorDatabase(rawDatabase);
  const legacyMarketData = !database.players.some((player) => player.marketStatus !== undefined);
  const namedClubs = database.clubs.map((club) => {
    if (isBrazilianClub(club.country)) return club;
    const name = cleanForeignClubName(club.name);
    return name === club.name ? club : { ...club, name };
  });
  const clubsData = disambiguateClubNames(namedClubs).map((club, index) => ({
    ...club,
    shortName: repairClubShortName(club.name, club.shortName),
    country: club.country ?? "Brasil",
    sourceCompetitionId: club.sourceCompetitionId ?? club.transfermarkt?.sourceCompetitionId,
    state: club.state ?? clubStates[club.name],
    level: club.level ?? Math.max(1, 16 - Object.keys(clubs).indexOf(club.division) * 3 - (index % 4)),
    coachName: club.coachName ?? "Técnico interino",
    kitStyle: club.kitStyle ?? "listrada",
  }));
  let players = enforceEditorSquadLimit(database.players.map((player) => ({
    ...player,
    starRating: player.starRating ?? (player.overall >= 82 ? 4 : player.overall >= 76 ? 3 : 2),
    qualityPrimary: !player.qualityPrimary || (player.qualityPrimary === "Passe" && player.qualitySecondary === "Marcação") ? ({ G: "Colocação", L: "Cruzamento", Z: "Desarme", M: "Armação", A: "Finalização" } as const)[player.primaryPosition] : player.qualityPrimary,
    qualitySecondary: !player.qualitySecondary || (player.qualityPrimary === "Passe" && player.qualitySecondary === "Marcação") ? ({ G: "Reflexo", L: "Velocidade", Z: "Cabeceio", M: "Passe", A: "Velocidade" } as const)[player.primaryPosition] : player.qualitySecondary,
    energy: player.energy ?? 100,
    salaryMonthlyBrl: player.salaryMonthlyBrl ?? player.overall * 1000,
    marketValueBrl: player.marketValueBrl ?? Math.round((player.overall / 18) * 1_000_000),
    goals: player.goals ?? 0,
    assists: player.assists ?? 0,
    ownGoals: player.ownGoals ?? 0,
    averageRating: player.averageRating ?? null,
    contractEndsOn: player.contractEndsOn ?? "2027-12-31",
    marketStatus: player.marketStatus === "sale" || player.marketStatus === "loan" ? player.marketStatus : "normal",
  })));
  if (legacyMarketData) {
    const seeded = new Map<string, EditorPlayerMarketStatus>();
    for (const club of clubsData) {
      const roster = players.filter((player) => player.clubId === club.id).sort((a, b) => b.shirtNumber - a.shirtNumber);
      if (roster[0]) seeded.set(roster[0].id, "sale");
      if (roster[1]) seeded.set(roster[1].id, "loan");
    }
    players = players.map((player) => ({ ...player, marketStatus: seeded.get(player.id) ?? player.marketStatus }));
  }
  return { clubs: clubsData, players };
}

export function buildSquadFromDatabase(database: EditorDatabase, clubName: string, allowIncomplete = false): Player[] | null {
  const selectedClub = database.clubs.find((club) => club.name === clubName);
  const players = database.players.filter((player) => (player.loan ? isLoanAtClub(player.loan, selectedClub?.id ?? "") : player.clubId === selectedClub?.id)).slice(0, MAX_CLUB_SQUAD_SIZE);
  if (!selectedClub || (!allowIncomplete && players.length < 11)) return null;
  return players.map((player, index) => ({
    id: index + 1,
    sourceId: player.id,
    registrationStatus: player.registrationStatus,
    condition: player.condition,
    shirtNumber: player.shirtNumber,
    name: player.name,
    position: player.primaryPosition,
    secondaryPosition: player.secondaryPosition,
    foot: player.preferredFoot === "A" ? "D" : player.preferredFoot,
    overall: player.overall,
    energy: player.energy,
    salary: Math.round(player.salaryMonthlyBrl / 1000),
    passValue: Number((player.marketValueBrl / 1_000_000).toFixed(6)),
    goals: player.goals,
    assists: player.assists,
    ownGoals: player.ownGoals,
    traits: `${player.qualityPrimary.slice(0, 3)}/${player.qualitySecondary.slice(0, 3)}`,
    age: player.age,
    avgRating: player.averageRating,
    contractUntil: player.contractEndsOn,
    loan: player.loan,
    acquisitionType: player.loan ? player.loan.status === "active" ? "loan" : "permanent" : undefined,
    loanExpiresOn: player.loan?.status === "active" ? player.loan.endsOn ?? undefined : undefined,
    marketValue: Number((player.marketValueBrl / 1_000_000).toFixed(6)),
    marketAvailability: player.marketStatus ?? "normal",
  }));
}
