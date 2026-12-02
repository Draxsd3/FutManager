import type { EditorDatabase, CareerSave } from "./editor-data";
import type { CareerSeason, SeasonFixture, SeasonCompetitionType } from "./season";
import type { SaCompetitionFormat, SaTournamentRegistration } from "./sa-formats";
import { getReal2026Groups, resolveRealGroups } from "./real-2026-groups";

export const LIBERTADORES_ID = "international:CONMEBOL Libertadores";
export const SUDAMERICANA_ID = "international:CONMEBOL Sul-Americana";
export const RECOPA_ID = "international:Recopa Sul-Americana";

export const CONTINENTAL_COMPETITION_IDS = [LIBERTADORES_ID, SUDAMERICANA_ID, RECOPA_ID] as const;

export type ContinentalQualification = {
  season: number;
  libertadores: string[];
  sudamericana: string[];
  /** Previous season continental winners, if known. */
  recopa?: { libertadoresWinnerId: string; sudamericanaWinnerId: string };
  /** Human-readable notes for debugging/UI. */
  notes: string[];
};

type ClubRef = { id: string; name: string; country: string; level: number; sourceCompetitionId?: string; sourceCompetitionTier?: number; division?: string };

function seededOrder<T extends { name: string }>(clubs: T[]): T[] {
  return [...clubs].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

function byStrength(clubs: ClubRef[]): ClubRef[] {
  return [...clubs].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, "pt-BR"));
}

type StandingRow = { clubId: string; club: string; played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number; points: number };
function localStandings(fixtures: SeasonFixture[], competitionId: string): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  const ensure = (clubId: string, club: string) => {
    let row = rows.get(clubId);
    if (!row) { row = { clubId, club, played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, points: 0 }; rows.set(clubId, row); }
    return row;
  };
  for (const f of fixtures.filter((item) => item.competitionId === competitionId && (!item.stage || item.stage === "groups"))) {
    ensure(f.homeClubId, f.home); ensure(f.awayClubId, f.away);
    if (f.status !== "played" || f.homeScore === undefined || f.awayScore === undefined) continue;
    const home = ensure(f.homeClubId, f.home); const away = ensure(f.awayClubId, f.away);
    home.played++; away.played++; home.goalsFor += f.homeScore; home.goalsAgainst += f.awayScore; away.goalsFor += f.awayScore; away.goalsAgainst += f.homeScore;
    if (f.homeScore > f.awayScore) { home.wins++; home.points += 3; away.losses++; }
    else if (f.homeScore < f.awayScore) { away.wins++; away.points += 3; home.losses++; }
    else { home.draws++; away.draws++; home.points++; away.points++; }
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || (b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst) || b.goalsFor - a.goalsFor || a.club.localeCompare(b.club, "pt-BR"));
}

function fixtureId(season: number, competitionId: string, round: number, homeId: string, awayId: string) {
  return `${season}:${competitionId}:${round}:${homeId}:${awayId}`;
}

function makeFixture(input: Omit<SeasonFixture, "id" | "status"> & { status?: SeasonFixture["status"] }): SeasonFixture {
  return {
    ...input,
    id: fixtureId(input.season, input.competitionId, input.competitionRound, input.homeClubId, input.awayClubId),
    status: input.status ?? "scheduled",
  };
}

function cupRoundLabel(participantCount: number) {
  if (participantCount <= 2) return "Final";
  if (participantCount <= 4) return "Semifinal";
  if (participantCount <= 8) return "Quartas de final";
  if (participantCount <= 16) return "Oitavas de final";
  return "Fase eliminatória";
}

/** Pragmatic 2026/reference group-stage slots. Total 32 for each competition.
 * Assumptions: no prelim phases, no cross-competition transfers, holders not auto-seeded unless known.
 * Brazil/Argentina get larger shares reflecting real allocations; others get 2 each.
 */
const LIB_SLOTS: Record<string, number> = {
  Brasil: 7, Argentina: 6, Chile: 2, Colômbia: 2, Uruguai: 2, Paraguai: 2, Peru: 2, Equador: 2, Bolívia: 2, Venezuela: 2,
  // 29 total; remaining 3 filled by best unqualified clubs across all SA countries.
};
const SUD_SLOTS: Record<string, number> = {
  Brasil: 6, Argentina: 6, Chile: 2, Colômbia: 2, Uruguai: 2, Paraguai: 2, Peru: 2, Equador: 2, Bolívia: 2, Venezuela: 2,
  // 28 total; remaining 4 filled by best unqualified clubs.
};

const SA_COUNTRIES = ["Argentina", "Bolívia", "Chile", "Colômbia", "Equador", "Paraguai", "Peru", "Uruguai", "Venezuela"] as const;

export function isContinentalCompetition(id: string): boolean {
  return id === LIBERTADORES_ID || id === SUDAMERICANA_ID || id === RECOPA_ID;
}

export function continentalCompetitionName(id: string): string {
  if (id === LIBERTADORES_ID) return "CONMEBOL Libertadores";
  if (id === SUDAMERICANA_ID) return "CONMEBOL Sudamericana";
  if (id === RECOPA_ID) return "Recopa Sudamericana";
  return id;
}

export function continentalFormatDescription(id: string): string {
  if (id === LIBERTADORES_ID) return "8 grupos de 4 · turno e returno · 2 por grupo avançam · oitavas/ quartas/ semi ida e volta · final em jogo único · referência 2026 simplificada";
  if (id === SUDAMERICANA_ID) return "8 grupos de 4 · turno e returno · 2 por grupo avançam · oitavas/ quartas/ semi ida e volta · final em jogo único · referência 2026 simplificada";
  if (id === RECOPA_ID) return "Campeão da Libertadores x Campeão da Sudamericana · ida e volta · referência";
  return "";
}

function clubRefs(database: EditorDatabase): ClubRef[] {
  return database.clubs.map((c) => ({
    id: c.id, name: c.name, country: c.country, level: c.level ?? 0,
    sourceCompetitionId: c.sourceCompetitionId, sourceCompetitionTier: c.sourceCompetitionTier, division: c.division,
  }));
}

function previousWinners(save?: CareerSave): { libertadoresWinnerId?: string; sudamericanaWinnerId?: string } {
  const history = save?.progress?.championHistory ?? [];
  // Look up most recent winners from any season.
  let lib: { season: number; clubId: string } | undefined;
  let sud: { season: number; clubId: string } | undefined;
  for (const record of history) {
    if (record.competitionId === LIBERTADORES_ID && (!lib || record.season > lib.season)) lib = { season: record.season, clubId: record.championId };
    if (record.competitionId === SUDAMERICANA_ID && (!sud || record.season > sud.season)) sud = { season: record.season, clubId: record.championId };
  }
  return { libertadoresWinnerId: lib?.clubId, sudamericanaWinnerId: sud?.clubId };
}

function domesticQualifiersFromSeason(season: CareerSeason, country: string, database: EditorDatabase): { lib: string[]; sud: string[]; notes: string[] } {
  const notes: string[] = [];
  const refs = clubRefs(database);
  const byId = new Map(refs.map((c) => [c.id, c]));
  const inCountry = (id: string) => byId.get(id)?.country === country;

  if (country === "Brasil") {
    // Use Série A standings and Copa do Brasil winner when available.
    const serieA = season.fixtures.filter((f) => f.competitionId === "league:Brasil:Série A");
    const serieATable = serieA.length ? localStandings(season.fixtures, "league:Brasil:Série A") : [];
    const serieADone = serieA.length > 0 && serieA.every((f) => f.status === "played" || f.status === "cancelled");
    const cdb = season.fixtures.filter((f) => f.competitionId === "national:Copa do Brasil");
    const cdbFinal = cdb.filter((f) => f.status === "played").sort((a, b) => b.competitionRound - a.competitionRound)[0];
    const cdbWinner = cdbFinal?.winnerClubId;

    const lib: string[] = [];
    const sud: string[] = [];
    if (serieADone && serieATable.length >= 8) {
      for (const row of serieATable.slice(0, 6)) lib.push(row.clubId);
      for (const row of serieATable.slice(6, 12)) sud.push(row.clubId);
      notes.push("Brasil: vagas derivadas da classificação final da Série A (simplificado).");
    } else {
      // Fallback seeding by club level among Série A clubs.
      const serieAClubs = byStrength(refs.filter((c) => c.country === "Brasil" && c.division === "Série A"));
      for (const c of serieAClubs.slice(0, 6)) lib.push(c.id);
      for (const c of serieAClubs.slice(6, 12)) sud.push(c.id);
      notes.push("Brasil: Série A incompleta/indisponível; vagas semeadas por nível dos clubes da Série A (placeholder).");
    }
    if (cdbWinner && inCountry(cdbWinner)) {
      if (!lib.includes(cdbWinner)) { lib.unshift(cdbWinner); notes.push("Brasil: campeão da Copa do Brasil recebe vaga na Libertadores (simplificado)."); }
      // Keep lib size within slot budget by removing last seeded if over.
    } else if (cdb.length) {
      notes.push("Brasil: Copa do Brasil sem campeão concluído; vaga de copa não aplicada.");
    }
    return { lib: [...new Set(lib)], sud: [...new Set(sud)].filter((id) => !lib.includes(id)), notes };
  }

  // SA domestic league: use top clubs by standings in that country's top-tier SA competition if present in season fixtures.
  const countryComps = season.fixtures.filter((f) => {
    const club = byId.get(f.homeClubId);
    return club?.country === country && (f.type === "league" || f.type === "continental") && f.competitionId.startsWith("league:");
  });
  const compIds = [...new Set(countryComps.map((f) => f.competitionId))];
  // Pick the sourceCompetitionId top-tier (tier 1) where possible.
  const topCompId = compIds.find((id) => {
    const f = countryComps.find((x) => x.competitionId === id);
    const club = f ? byId.get(f.homeClubId) : undefined;
    return club?.sourceCompetitionTier === 1;
  }) ?? compIds[0];

  if (topCompId) {
    const compFixtures = season.fixtures.filter((f) => f.competitionId === topCompId);
    const done = compFixtures.every((f) => f.status === "played" || f.status === "cancelled");
    const table = localStandings(season.fixtures, topCompId);
    if (done && table.length >= 4) {
      const libCount = Math.max(2, (LIB_SLOTS[country] ?? 2) - 0);
      const sudCount = Math.max(2, SUD_SLOTS[country] ?? 2);
      const lib = table.slice(0, libCount).map((r) => r.clubId);
      const sud = table.slice(libCount, libCount + sudCount).map((r) => r.clubId).filter((id) => !lib.includes(id));
      notes.push(`${country}: vagas derivadas da classificação final de ${compFixtures[0]?.competitionName ?? topCompId} (simplificado).`);
      return { lib, sud, notes };
    }
    notes.push(`${country}: liga doméstica incompleta; vagas semeadas por nível (placeholder).`);
  }

  // Fallback: top clubs by level in country.
  const countryClubs = byStrength(refs.filter((c) => c.country === country));
  const libCount = LIB_SLOTS[country] ?? 2;
  const sudCount = SUD_SLOTS[country] ?? 2;
  const lib = countryClubs.slice(0, libCount).map((c) => c.id);
  const sud = countryClubs.slice(libCount, libCount + sudCount).map((c) => c.id).filter((id) => !lib.includes(id));
  if (!topCompId) notes.push(`${country}: sem liga doméstica na temporada; vagas semeadas por nível (placeholder).`);
  return { lib, sud, notes };
}

export function deriveContinentalQualification(database: EditorDatabase, seasonYear: number, previousSeason?: CareerSeason, save?: CareerSave): ContinentalQualification {
  const notes: string[] = [];
  const lib: string[] = [];
  const sud: string[] = [];
  const prevWinners = previousWinners(save);

  const countries = ["Brasil", ...SA_COUNTRIES];
  for (const country of countries) {
    const q = previousSeason
      ? domesticQualifiersFromSeason(previousSeason, country, database)
      : (() => {
        const refs = byStrength(clubRefs(database).filter((c) => c.country === country && (country === "Brasil" ? c.division === "Série A" : true)));
        const libCount = LIB_SLOTS[country] ?? 2;
        const sudCount = SUD_SLOTS[country] ?? 2;
        const l = refs.slice(0, libCount).map((c) => c.id);
        const s = refs.slice(libCount, libCount + sudCount).map((c) => c.id);
        return { lib: l, sud: s, notes: [`${country}: sem temporada anterior; vagas semeadas por nível (placeholder inicial).`] };
      })();
    notes.push(...q.notes);
    for (const id of q.lib) if (!lib.includes(id)) lib.push(id);
    for (const id of q.sud) if (!lib.includes(id) && !sud.includes(id)) sud.push(id);
  }

  // Fill to 32 with best remaining SA clubs by level.
  const allSa = byStrength(clubRefs(database).filter((c) => c.country === "Brasil" || (SA_COUNTRIES as readonly string[]).includes(c.country)));
  for (const c of allSa) {
    if (lib.length >= 32) break;
    if (!lib.includes(c.id)) lib.push(c.id);
  }
  for (const c of allSa) {
    if (sud.length >= 32) break;
    if (!lib.includes(c.id) && !sud.includes(c.id)) sud.push(c.id);
  }

  // Trim to exact 32.
  const libertadores = lib.slice(0, 32);
  const sudamericana = sud.filter((id) => !libertadores.includes(id)).slice(0, 32);
  // Fill sudamericana again if trimming caused shortage.
  for (const c of allSa) {
    if (sudamericana.length >= 32) break;
    if (!libertadores.includes(c.id) && !sudamericana.includes(c.id)) sudamericana.push(c.id);
  }

  notes.push(`Libertadores: ${libertadores.length} clubes qualificados. Sudamericana: ${sudamericana.length} clubes qualificados.`);

  const recopa = prevWinners.libertadoresWinnerId && prevWinners.sudamericanaWinnerId
    ? { libertadoresWinnerId: prevWinners.libertadoresWinnerId, sudamericanaWinnerId: prevWinners.sudamericanaWinnerId }
    : undefined;
  if (!recopa) notes.push("Recopa: sem campeões anteriores de Libertadores/Sudamericana; competição não gerada.");

  return { season: seasonYear, libertadores, sudamericana, recopa, notes };
}

function buildGroupStageFixtures(input: {
  clubs: ClubRef[];
  season: number;
  competitionId: string;
  competitionName: string;
  type: SeasonCompetitionType;
  groupCount: number;
  doubleRoundRobin: boolean;
}): { groups: { name: string; clubIds: string[] }[]; fixtures: SeasonFixture[] } {
  const clubs = seededOrder(input.clubs);
  const groups = Array.from({ length: input.groupCount }, (_, i) => ({ name: `Grupo ${String.fromCharCode(65 + i)}`, clubIds: [] as string[] }));
  clubs.forEach((club, index) => { groups[index % input.groupCount].clubIds.push(club.id); });

  const fixtures: SeasonFixture[] = [];
  for (const group of groups) {
    const groupClubs = group.clubIds.map((id) => clubs.find((c) => c.id === id)!).filter(Boolean);
    const teams: (ClubRef | null)[] = groupClubs.length % 2 === 1 ? [...groupClubs, null] : [...groupClubs];
    const rounds = teams.length - 1;
    const half: SeasonFixture[][] = [];
    const rotating = [...teams];
    for (let r = 0; r < rounds; r++) {
      const roundFixtures: SeasonFixture[] = [];
      for (let i = 0; i < rotating.length / 2; i++) {
        const a = rotating[i];
        const b = rotating[rotating.length - 1 - i];
        if (!a || !b) continue;
        const swap = (r + i) % 2 === 1;
        const home = swap ? b : a;
        const away = swap ? a : b;
        const round = r + 1;
        roundFixtures.push(makeFixture({
          competitionId: input.competitionId, competitionName: input.competitionName, type: input.type,
          season: input.season, competitionRound: round, calendarRound: 0,
          stage: "groups", groupName: group.name, roundLabel: `${round}ª rodada`,
          homeClubId: home.id, home: home.name, awayClubId: away.id, away: away.name,
        }));
      }
      half.push(roundFixtures);
      const fixed = rotating[0];
      const tail = rotating.slice(1);
      tail.unshift(tail.pop()!);
      rotating.splice(0, rotating.length, fixed, ...tail);
    }
    fixtures.push(...half.flat());
    if (input.doubleRoundRobin) {
      half.forEach((roundFixtures, idx) => {
        const round = rounds + idx + 1;
        for (const f of roundFixtures) {
          fixtures.push(makeFixture({
            competitionId: f.competitionId, competitionName: f.competitionName, type: f.type, season: f.season,
            competitionRound: round, calendarRound: 0, stage: "groups", groupName: group.name,
            roundLabel: `${round}ª rodada`,
            homeClubId: f.awayClubId, home: f.away, awayClubId: f.homeClubId, away: f.home,
          }));
        }
      });
    }
  }
  return { groups, fixtures };
}

function buildGroupStageFixturesFromGroups(input: {
  groups: { name: string; clubIds: string[] }[];
  clubsById: Map<string, ClubRef>;
  season: number;
  competitionId: string;
  competitionName: string;
  type: SeasonCompetitionType;
  doubleRoundRobin: boolean;
}): { groups: { name: string; clubIds: string[] }[]; fixtures: SeasonFixture[] } {
  const fixtures: SeasonFixture[] = [];
  for (const group of input.groups) {
    const groupClubs = group.clubIds.map((id) => input.clubsById.get(id)).filter((c): c is ClubRef => !!c);
    const teams: (ClubRef | null)[] = groupClubs.length % 2 === 1 ? [...groupClubs, null] : [...groupClubs];
    const rounds = teams.length - 1;
    const half: SeasonFixture[][] = [];
    const rotating = [...teams];
    for (let r = 0; r < rounds; r++) {
      const roundFixtures: SeasonFixture[] = [];
      for (let i = 0; i < rotating.length / 2; i++) {
        const a = rotating[i];
        const b = rotating[rotating.length - 1 - i];
        if (!a || !b) continue;
        const swap = (r + i) % 2 === 1;
        const home = swap ? b : a;
        const away = swap ? a : b;
        const round = r + 1;
        roundFixtures.push(makeFixture({
          competitionId: input.competitionId, competitionName: input.competitionName, type: input.type,
          season: input.season, competitionRound: round, calendarRound: 0,
          stage: "groups", groupName: group.name, roundLabel: `${round}ª rodada`,
          homeClubId: home.id, home: home.name, awayClubId: away.id, away: away.name,
        }));
      }
      half.push(roundFixtures);
      const fixed = rotating[0];
      const tail = rotating.slice(1);
      tail.unshift(tail.pop()!);
      rotating.splice(0, rotating.length, fixed, ...tail);
    }
    fixtures.push(...half.flat());
    if (input.doubleRoundRobin) {
      half.forEach((roundFixtures, idx) => {
        const round = rounds + idx + 1;
        for (const f of roundFixtures) {
          fixtures.push(makeFixture({
            competitionId: f.competitionId, competitionName: f.competitionName, type: f.type, season: f.season,
            competitionRound: round, calendarRound: 0, stage: "groups", groupName: group.name,
            roundLabel: `${round}ª rodada`,
            homeClubId: f.awayClubId, home: f.away, awayClubId: f.homeClubId, away: f.home,
          }));
        }
      });
    }
  }
  return { groups: input.groups, fixtures };
}

function buildKnockoutPlaceholders(input: {
  season: number;
  competitionId: string;
  competitionName: string;
  type: SeasonCompetitionType;
  roundOffset: number;
  legs: number[];
  firstRoundPairs: number;
}): SeasonFixture[] {
  const fixtures: SeasonFixture[] = [];
  let pairs = input.firstRoundPairs;
  let round = input.roundOffset;
  input.legs.forEach((legs, stage) => {
    const label = cupRoundLabel(pairs * 2);
    for (let leg = 1; leg <= legs; leg++) {
      for (let tie = 0; tie < pairs; tie++) {
        fixtures.push(makeFixture({
          competitionId: input.competitionId, competitionName: input.competitionName, type: input.type,
          season: input.season, competitionRound: round + leg - 1, calendarRound: 0,
          stage: "knockout", knockoutStage: stage, tieIndex: tie, leg,
          roundLabel: legs === 2 ? `${label} · ${leg === 1 ? "ida" : "volta"}` : label,
          homeClubId: `pending:${input.competitionId}:ko:${stage}:${tie}:h`,
          awayClubId: `pending:${input.competitionId}:ko:${stage}:${tie}:a`,
          home: "A definir", away: "A definir", status: "locked",
        }));
      }
    }
    round += legs;
    pairs = Math.max(1, Math.floor(pairs / 2));
  });
  return fixtures;
}

export function buildContinentalTournament(input: {
  database: EditorDatabase;
  season: number;
  competitionId: string;
  clubIds: string[];
  managerClubId?: string;
}): { registration: SaTournamentRegistration; fixtures: SeasonFixture[] } | null {
  const { database, season, competitionId, clubIds } = input;
  const refs = clubRefs(database);
  const byId = new Map(refs.map((c) => [c.id, c]));
  const clubs = clubIds.map((id) => byId.get(id)).filter((c): c is ClubRef => !!c);
  const realGroupsForComp = season === 2026 ? getReal2026Groups(competitionId) : null;
  const resolvedRealForComp = realGroupsForComp ? resolveRealGroups(database, realGroupsForComp) : null;
  const hasRealGroups = !!(resolvedRealForComp && resolvedRealForComp.length === 8 && resolvedRealForComp.every((g) => g.clubIds.length === 4));
  const hasPartialRealGroups = !!(resolvedRealForComp && resolvedRealForComp.length === 8 && resolvedRealForComp.some((g) => g.clubIds.length > 0));
  if (clubs.length < 2 && !hasRealGroups && !hasPartialRealGroups) return null;

  const competitionName = continentalCompetitionName(competitionId);
  const type: SeasonCompetitionType = "continental";

  if (competitionId === RECOPA_ID) {
    // Two-leg tie.
    const [home, away] = seededOrder(clubs).slice(0, 2);
    if (!home || !away) return null;
    const format: SaCompetitionFormat = {
      kind: "knockout-cup", description: continentalFormatDescription(competitionId),
      knockoutLegs: [2], notes: "Recopa em ida e volta; sem gol fora; empate agregado decidido por pênaltis determinísticos.",
    };
    const fixtures = [1, 2].map((leg) => makeFixture({
      competitionId, competitionName, type, season,
      competitionRound: leg, calendarRound: 0, stage: "knockout", knockoutStage: 0, tieIndex: 0, leg,
      roundLabel: `Final · ${leg === 1 ? "ida" : "volta"}`,
      homeClubId: leg === 1 ? home.id : away.id,
      home: leg === 1 ? home.name : away.name,
      awayClubId: leg === 1 ? away.id : home.id,
      away: leg === 1 ? away.name : home.name,
      status: "scheduled",
    }));
    const registration: SaTournamentRegistration = {
      engine: "sa", competitionId, groups: [{ name: "Final", clubIds: [home.id, away.id] }], format, incomplete: [],
    };
    return { registration, fixtures };
  }

  // Libertadores / Sudamericana: 8 groups of 4, double round-robin, top 2 advance, KO 2/2/2/1.
  const format: SaCompetitionFormat = {
    kind: "groups-knockout",
    description: continentalFormatDescription(competitionId),
    groups: 8,
    qualifyPerGroup: 2,
    doubleRoundRobin: true,
    knockoutLegs: [2, 2, 2, 1],
    notes: "Simplificação 2026: sem fases preliminares, sem transferências entre Libertadores/Sudamericana, sem gol qualificado fora, final em jogo único.",
  };

  const allRefs = clubRefs(database);
  const allById = new Map(allRefs.map((c) => [c.id, c]));
  const buildRealFilledGroups = () => {
    if (!resolvedRealForComp) return null;
    const used = new Set<string>();
    const filled = resolvedRealForComp.map((g) => ({ name: g.name, clubIds: g.clubIds.filter((id) => { if (used.has(id)) return false; used.add(id); return true; }) }));
    const pool = [...clubs, ...allRefs.filter((c) => c.country === "Brasil" || (SA_COUNTRIES as readonly string[]).includes(c.country))]
      .filter((c, i, arr) => arr.findIndex((x) => x.id === c.id) === i && !used.has(c.id))
      .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, "pt-BR"));
    for (const g of filled) {
      while (g.clubIds.length < 4 && pool.length) g.clubIds.push(pool.shift()!.id);
    }
    return filled.every((g) => g.clubIds.length === 4) ? filled : null;
  };
  const realFilled = hasRealGroups ? resolvedRealForComp!.map((g) => ({ name: g.name, clubIds: g.clubIds })) : buildRealFilledGroups();
  const useRealFilled = !!(realFilled && realFilled.length === 8 && realFilled.every((g) => g.clubIds.length === 4));
  const { groups, fixtures: groupFixtures } = useRealFilled
    ? buildGroupStageFixturesFromGroups({
      groups: realFilled!,
      clubsById: allById,
      season, competitionId, competitionName, type, doubleRoundRobin: true,
    })
    : buildGroupStageFixtures({
      clubs: clubs.slice(0, 32), season, competitionId, competitionName, type, groupCount: 8, doubleRoundRobin: true,
    });
  const lastGroupRound = Math.max(0, ...groupFixtures.map((f) => f.competitionRound));
  const knockoutFixtures = buildKnockoutPlaceholders({
    season, competitionId, competitionName, type, roundOffset: lastGroupRound + 1, legs: [2, 2, 2, 1], firstRoundPairs: 8,
  });
  const registration: SaTournamentRegistration = {
    engine: "sa", competitionId, groups, format, incomplete: [],
  };
  return { registration, fixtures: [...groupFixtures, ...knockoutFixtures] };
}

export function continentalClubIdsForSeason(database: EditorDatabase, seasonYear: number, previousSeason?: CareerSeason, save?: CareerSave): ContinentalQualification {
  return deriveContinentalQualification(database, seasonYear, previousSeason, save);
}

export function buildContinentalSeasonFixtures(input: {
  database: EditorDatabase;
  season: number;
  qualification: ContinentalQualification;
  managerClubId: string;
}): { tournaments: SaTournamentRegistration[]; fixtures: SeasonFixture[] } {
  const { database, season, qualification, managerClubId } = input;
  const tournaments: SaTournamentRegistration[] = [];
  const fixtures: SeasonFixture[] = [];

  const add = (competitionId: string, clubIds: string[]) => {
    const real = season === 2026 ? getReal2026Groups(competitionId) : null;
    const resolvedReal = real ? resolveRealGroups(database, real) : null;
    const inReal = !!resolvedReal?.some((g) => g.clubIds.includes(managerClubId));
    if (!clubIds.includes(managerClubId) && !inReal) return; // only include if manager participates
    const built = buildContinentalTournament({ database, season, competitionId, clubIds, managerClubId });
    if (!built) return;
    tournaments.push(built.registration);
    fixtures.push(...built.fixtures);
  };

  add(LIBERTADORES_ID, qualification.libertadores);
  add(SUDAMERICANA_ID, qualification.sudamericana);
  if (qualification.recopa) {
    add(RECOPA_ID, [qualification.recopa.libertadoresWinnerId, qualification.recopa.sudamericanaWinnerId]);
  }

  return { tournaments, fixtures };
}

/** Simulate continental fixtures for world scope - includes all qualified clubs, not just manager. */
export function buildWorldContinentalSeasonFixtures(input: {
  database: EditorDatabase;
  season: number;
  qualification: ContinentalQualification;
  managerClubId: string;
}): { tournaments: SaTournamentRegistration[]; fixtures: SeasonFixture[] } {
  const { database, season, qualification, managerClubId } = input;
  const tournaments: SaTournamentRegistration[] = [];
  const fixtures: SeasonFixture[] = [];

  const add = (competitionId: string, clubIds: string[]) => {
    const built = buildContinentalTournament({ database, season, competitionId, clubIds, managerClubId });
    if (!built) return;
    tournaments.push(built.registration);
    fixtures.push(...built.fixtures);
  };

  const hasLibReal = season === 2026 && !!getReal2026Groups(LIBERTADORES_ID);
  const hasSudReal = season === 2026 && !!getReal2026Groups(SUDAMERICANA_ID);
  if (qualification.libertadores.length >= 8 || hasLibReal) add(LIBERTADORES_ID, qualification.libertadores);
  if (qualification.sudamericana.length >= 8 || hasSudReal) add(SUDAMERICANA_ID, qualification.sudamericana);
  if (qualification.recopa) add(RECOPA_ID, [qualification.recopa.libertadoresWinnerId, qualification.recopa.sudamericanaWinnerId]);

  return { tournaments, fixtures };
}

export function simpleContinentalCalendar(fixtures: SeasonFixture[], seasonYear: number): SeasonFixture[] {
  const DAY = 86_400_000;
  // Continental calendar: groups Feb-May, knockouts Jul-Nov, final Nov. Pragmatic/simple.
  const anchors: Record<string, number> = {
    [LIBERTADORES_ID]: Math.floor(Date.parse(`${seasonYear}-02-18T12:00:00Z`) / DAY),
    [SUDAMERICANA_ID]: Math.floor(Date.parse(`${seasonYear}-02-25T12:00:00Z`) / DAY),
    [RECOPA_ID]: Math.floor(Date.parse(`${seasonYear}-02-11T12:00:00Z`) / DAY),
  };
  const byCompRound = new Map<string, SeasonFixture[]>();
  for (const f of fixtures) {
    const key = `${f.competitionId}:${f.competitionRound}`;
    byCompRound.set(key, [...(byCompRound.get(key) ?? []), f]);
  }
  const compRounds = [...new Set(fixtures.map((f) => `${f.competitionId}:${f.competitionRound}`))]
    .map((key) => {
      const [competitionId, roundText] = key.split(":").reduce((acc, part, i, arr) => {
        // competitionId contains colons; round is last segment
        if (i === arr.length - 1) return [acc[0], part] as [string, string];
        return [acc[0] ? `${acc[0]}:${part}` : part, acc[1]] as [string, string];
      }, ["", ""] as [string, string]);
      return { key, competitionId, round: Number(roundText) };
    })
    .sort((a, b) => a.competitionId.localeCompare(b.competitionId) || a.round - b.round);

  const dated = new Map<string, SeasonFixture>();
  const perCompOffset = new Map<string, number>();
  for (const { key, competitionId, round } of compRounds) {
    const base = anchors[competitionId] ?? Math.floor(Date.parse(`${seasonYear}-03-01T12:00:00Z`) / DAY);
    const offset = perCompOffset.get(competitionId) ?? 0;
    // Space rounds by 14 days for continental (midweek-ish feel, but we only have dates).
    const day = base + (round - 1) * 14;
    perCompOffset.set(competitionId, offset + 1);
    const iso = new Date(day * DAY).toISOString().slice(0, 10);
    for (const f of byCompRound.get(key) ?? []) {
      dated.set(f.id, { ...f, scheduledDate: iso, calendarRound: 10000 + (day - base), dateSource: "projection" });
    }
  }
  return fixtures.map((f) => dated.get(f.id) ?? f);
}

export function isContinentalFixture(fixture: SeasonFixture): boolean {
  return isContinentalCompetition(fixture.competitionId);
}

/** Filter qualification to clubs that actually exist in DB. */
export function sanitizeQualification(database: EditorDatabase, q: ContinentalQualification): ContinentalQualification {
  const ids = new Set(database.clubs.map((c) => c.id));
  const libertadores = q.libertadores.filter((id) => ids.has(id));
  const sudamericana = q.sudamericana.filter((id) => ids.has(id) && !libertadores.includes(id));
  const recopa = q.recopa && ids.has(q.recopa.libertadoresWinnerId) && ids.has(q.recopa.sudamericanaWinnerId) ? q.recopa : undefined;
  return { ...q, libertadores, sudamericana, recopa };
}