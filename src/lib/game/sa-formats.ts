import type { EditorDatabase } from "./editor-data";
import type { SeasonFixture, SeasonCompetitionType } from "./season";
import { southAmerica2026Competitions } from "../importer/transfermarkt-regions";
import { getReal2026Groups, resolveRealGroups } from "./real-2026-groups";
import { getReal2026Roster, resolveRealRosterClubs } from "./real-2026-rosters";

/**
 * Data-driven format definitions for South American domestic competitions.
 *
 * Assumptions (2026/reference, deterministic):
 * - Formats vary by season; these are reasonable reference implementations, not official fixtures.
 * - When docs are ambiguous, we pick a simple deterministic format and record it in `description`/`notes`.
 * - Promotion/relegation/promedios are modeled as metadata/guardrails only unless the engine has
 *   explicit support; no cross-competition automatic movement is applied for SA leagues.
 * - Continental competitions (Libertadores/Sudamericana/Recopa) are out of scope here.
 */

export type SaFormatKind =
  | "round-robin"      // single table, single or double round-robin
  | "groups-knockout"  // group stage(s) then knockout
  | "league-knockout"  // single league phase then knockout bracket
  | "knockout-cup";    // pure knockout cup

export type SaCompetitionFormat = {
  kind: SaFormatKind;
  description: string;
  /** For round-robin/league phase. Default false. */
  doubleRoundRobin?: boolean;
  /** Group count for groups-knockout. */
  groups?: number;
  /** Teams advancing per group. */
  qualifyPerGroup?: number;
  /** Teams advancing from a single league phase. */
  qualifyTotal?: number;
  /** Knockout legs per stage, from first knockout stage to final. [1,1,1] = single-leg. */
  knockoutLegs?: number[];
  /** Metadata only: real competition has promotion/relegation/promedios. Not auto-applied. */
  promotionSlots?: number;
  /** Metadata only. */
  relegationSlots?: number;
  /** Metadata only: average/promedios table used in real life. */
  usesPromedios?: boolean;
  /** Short assumption note shown in internal metadata/tests. */
  notes?: string;
};

export type SaTournamentRegistration = {
  competitionId: string;
  groups: { name: string; clubIds: string[] }[];
  format: SaCompetitionFormat;
  incomplete: string[];
  engine: "sa";
};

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
  if (participantCount <= 32) return "16 avos de final";
  if (participantCount <= 64) return "32 avos de final";
  return "Fase eliminatória";
}

function seededOrder<T extends { id: string; name: string }>(clubs: T[]): T[] {
  return [...clubs].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

function splitGroups<T>(items: T[], groupCount: number): T[][] {
  const groups = Array.from({ length: groupCount }, () => [] as T[]);
  items.forEach((item, index) => { groups[index % groupCount].push(item); });
  return groups;
}

function pairCount(n: number) {
  let size = 1;
  while (size < n) size *= 2;
  return size / 2;
}

/** Circle-method round-robin, returns flat fixtures. Avoids importing season.ts to prevent cycles. */
function buildRoundRobinFixtures(input: {
  clubs: { id: string; name: string }[];
  season: number;
  competitionId: string;
  competitionName: string;
  type: SeasonCompetitionType;
  doubleRoundRobin?: boolean;
  stage?: SeasonFixture["stage"];
  groupName?: string;
}): SeasonFixture[] {
  const teams = [...input.clubs].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  if (teams.length < 2) return [];
  const hasBye = teams.length % 2 === 1;
  const rotating: ({ id: string; name: string } | null)[] = hasBye ? [...teams, null] : [...teams];
  const firstLeg: SeasonFixture[][] = [];
  const rounds = rotating.length - 1;
  for (let roundIndex = 0; roundIndex < rounds; roundIndex += 1) {
    const fixtures: SeasonFixture[] = [];
    for (let pair = 0; pair < rotating.length / 2; pair += 1) {
      const left = rotating[pair];
      const right = rotating[rotating.length - 1 - pair];
      if (!left || !right) continue;
      const swap = (roundIndex + pair) % 2 === 1;
      const home = swap ? right : left;
      const away = swap ? left : right;
      const round = roundIndex + 1;
      fixtures.push(makeFixture({
        competitionId: input.competitionId,
        competitionName: input.competitionName,
        type: input.type,
        season: input.season,
        competitionRound: round,
        calendarRound: 0,
        stage: input.stage,
        groupName: input.groupName,
        roundLabel: `${round}ª rodada`,
        homeClubId: home.id,
        home: home.name,
        awayClubId: away.id,
        away: away.name,
      }));
    }
    firstLeg.push(fixtures);
    const fixed = rotating[0];
    const tail = rotating.slice(1);
    tail.unshift(tail.pop()!);
    rotating.splice(0, rotating.length, fixed, ...tail);
  }
  const all = firstLeg.flat();
  if (!input.doubleRoundRobin) return all;
  const second = firstLeg.flatMap((fixtures, index) => {
    const round = rounds + index + 1;
    return fixtures.map((f) => makeFixture({
      competitionId: f.competitionId, competitionName: f.competitionName, type: f.type, season: f.season,
      competitionRound: round, calendarRound: 0, stage: f.stage, groupName: f.groupName,
      roundLabel: `${round}ª rodada`,
      homeClubId: f.awayClubId, home: f.away, awayClubId: f.homeClubId, away: f.home,
    }));
  });
  return [...all, ...second];
}

function buildKnockoutFixtures(input: {
  season: number;
  competitionId: string;
  competitionName: string;
  type: SeasonCompetitionType;
  roundOffset: number;
  legs: number[];
  firstRoundPairs: number;
  labelPrefix?: string;
}): SeasonFixture[] {
  const fixtures: SeasonFixture[] = [];
  let pairs = input.firstRoundPairs;
  let round = input.roundOffset;
  input.legs.forEach((legs, stage) => {
    const label = input.labelPrefix ? `${input.labelPrefix} · ${cupRoundLabel(pairs * 2)}` : cupRoundLabel(pairs * 2);
    for (let leg = 1; leg <= legs; leg++) {
      for (let tie = 0; tie < pairs; tie++) {
        fixtures.push(makeFixture({
          competitionId: input.competitionId,
          competitionName: input.competitionName,
          type: input.type,
          season: input.season,
          competitionRound: round + leg - 1,
          calendarRound: 0,
          stage: "knockout",
          knockoutStage: stage,
          tieIndex: tie,
          leg,
          roundLabel: legs === 2 ? `${label} · ${leg === 1 ? "ida" : "volta"}` : label,
          homeClubId: `pending:${input.competitionId}:ko:${stage}:${tie}:h`,
          awayClubId: `pending:${input.competitionId}:ko:${stage}:${tie}:a`,
          home: "A definir",
          away: "A definir",
          status: "locked",
        }));
      }
    }
    round += legs;
    pairs = Math.max(1, Math.floor(pairs / 2));
  });
  return fixtures;
}

function buildCupFixtures(input: {
  clubs: { id: string; name: string }[];
  season: number;
  competitionId: string;
  competitionName: string;
  managerClubId?: string;
}): SeasonFixture[] {
  const clubs = seededOrder(input.clubs);
  if (clubs.length < 2) return [];
  const fixtures: SeasonFixture[] = [];
  let round = 1;
  let participants = clubs.map((club) => ({ id: club.id, name: club.name }));
  while (participants.length > 1) {
    const power = 2 ** Math.floor(Math.log2(participants.length));
    const byeCount = participants.length === power ? 0 : 2 * power - participants.length;
    const byeTeams = participants.slice(0, byeCount);
    const playing = participants.slice(byeCount);
    const winners: { id: string; name: string }[] = [...byeTeams];
    for (let index = 0; index + 1 < playing.length; index += 2) {
      const home = playing[index];
      const away = playing[index + 1];
      const tieIndex = Math.floor(index / 2);
      const hasKnown = !home.id.startsWith("pending:") && !away.id.startsWith("pending:");
      const isManagerMatch = !!input.managerClubId && (home.id === input.managerClubId || away.id === input.managerClubId);
      fixtures.push(makeFixture({
        competitionId: input.competitionId,
        competitionName: input.competitionName,
        type: "cup",
        season: input.season,
        competitionRound: round,
        calendarRound: 0,
        stage: "knockout",
        knockoutStage: round - 1,
        tieIndex,
        leg: 1,
        roundLabel: cupRoundLabel(participants.length),
        homeClubId: home.id,
        home: home.name,
        awayClubId: away.id,
        away: away.name,
        status: hasKnown ? "locked" : "locked",
      }));
      if (isManagerMatch) {
        winners.push({ id: input.managerClubId!, name: home.id === input.managerClubId ? home.name : away.name });
      } else {
        winners.push({ id: `pending:${input.competitionId}:ko:${round - 1}:${tieIndex}:winner`, name: "A definir" });
      }
    }
    // If odd placeholder somehow, ignore - shouldn't happen with power-of-two logic.
    participants = winners;
    round += 1;
  }
  // Mark manager path: first manager fixture scheduled, later locked until won.
  if (input.managerClubId) {
    const managerFixtures = fixtures.filter((f) => f.homeClubId === input.managerClubId || f.awayClubId === input.managerClubId)
      .sort((a, b) => a.competitionRound - b.competitionRound);
    managerFixtures.forEach((f, i) => { f.status = i === 0 ? "scheduled" : "locked"; });
  }
  // Non-manager fixtures with real participants remain locked and will be simulated when due.
  return fixtures;
}

export const SA_COMPETITION_FORMATS: Record<string, SaCompetitionFormat> = {
  // Argentina
  ARG1: { kind: "groups-knockout", description: "2 grupos · turno único no grupo · 8 por grupo ao mata-mata · jogo único", groups: 2, qualifyPerGroup: 8, knockoutLegs: [1, 1, 1, 1], notes: "Referência 2026 simplificada: sem interzonais extras; mata-mata em jogo único." },
  ARG2: { kind: "groups-knockout", description: "2 zonas · turno único na zona · 8 por zona ao mata-mata de acesso · jogo único", groups: 2, qualifyPerGroup: 8, knockoutLegs: [1, 1, 1, 1], promotionSlots: 2, relegationSlots: 2, notes: "Referência simplificada: promoção/rebaixamento real por tabela anual/promédios não auto-aplicados." },
  ARCA: { kind: "knockout-cup", description: "Copa nacional · mata-mata em jogo único", knockoutLegs: [1], notes: "Participantes limitados aos clubes importados da competição; sede neutra não modelada." },

  // Bolivia
  BO1A: { kind: "round-robin", description: "Liga anual · pontos corridos turno e returno", doubleRoundRobin: true, relegationSlots: 2, usesPromedios: true, notes: "Referência simplificada: formato anual; promédios/rebaixamento real não auto-aplicados." },
  BVC1: { kind: "knockout-cup", description: "Copa nacional · mata-mata em jogo único", knockoutLegs: [1] },

  // Chile
  CLPD: { kind: "round-robin", description: "Pontos corridos · turno e returno · 30 rodadas", doubleRoundRobin: true, relegationSlots: 2, notes: "Rebaixamento real não auto-aplicado." },
  CL2B: { kind: "round-robin", description: "Pontos corridos · turno e returno", doubleRoundRobin: true, promotionSlots: 2, relegationSlots: 2, notes: "Acesso/descenso real não auto-aplicado." },
  CHI3: { kind: "round-robin", description: "Pontos corridos · turno e returno", doubleRoundRobin: true, promotionSlots: 1, relegationSlots: 1, notes: "Acesso/descenso real não auto-aplicado." },
  CH1C: { kind: "knockout-cup", description: "Copa nacional · mata-mata em jogo único", knockoutLegs: [1] },

  // Colombia
  COL1: { kind: "league-knockout", description: "Fase regular turno único · 8 melhores aos quadrangulares/final simplificados em mata-mata", qualifyTotal: 8, knockoutLegs: [1, 1, 1], relegationSlots: 2, usesPromedios: true, notes: "Referência simplificada: quadrangulares semifinais modelados como mata-mata; promédios não auto-aplicados." },
  CO22: { kind: "league-knockout", description: "Fase regular turno único · 8 melhores ao mata-mata de acesso", qualifyTotal: 8, knockoutLegs: [1, 1, 1], promotionSlots: 2, notes: "Referência simplificada; acesso real não auto-aplicado." },
  COPO: { kind: "knockout-cup", description: "Copa nacional · mata-mata em jogo único", knockoutLegs: [1] },

  // Ecuador
  EC1N: { kind: "league-knockout", description: "Fase regular turno único · 8 melhores ao mata-mata final", qualifyTotal: 8, knockoutLegs: [1, 1, 1], relegationSlots: 2, notes: "Referência simplificada: hexagonais/fase 2 reais simplificados para mata-mata." },
  EC2L: { kind: "round-robin", description: "Pontos corridos · turno e returno", doubleRoundRobin: true, promotionSlots: 2, relegationSlots: 2, notes: "Referência simplificada; acesso/descenso real não auto-aplicado." },
  ECUP: { kind: "knockout-cup", description: "Copa nacional · mata-mata em jogo único", knockoutLegs: [1] },

  // Paraguay
  PR1A: { kind: "round-robin", description: "Torneio Apertura · turno e returno · 22 rodadas", doubleRoundRobin: true, relegationSlots: 2, usesPromedios: true, notes: "Apertura modelado como torneio curto; promédios/rebaixamento real não auto-aplicados." },
  PAR2: { kind: "round-robin", description: "Pontos corridos · turno e returno", doubleRoundRobin: true, promotionSlots: 2, relegationSlots: 2, notes: "Acesso/descenso real não auto-aplicado." },
  PYC1: { kind: "knockout-cup", description: "Copa nacional · mata-mata em jogo único", knockoutLegs: [1] },

  // Peru
  TDeA: { kind: "round-robin", description: "Torneio Apertura · turno único", doubleRoundRobin: false, relegationSlots: 2, usesPromedios: true, notes: "Apertura simplificado; Clausura/playoffs/acumulada reais não simulados separadamente." },
  PER2: { kind: "round-robin", description: "Pontos corridos · turno único · mata-mata de acesso simplificado ausente", doubleRoundRobin: false, promotionSlots: 2, relegationSlots: 2, notes: "Referência simplificada; acesso/descenso real não auto-aplicado." },
  PLI3: { kind: "groups-knockout", description: "Grupos regionais simplificados · melhores avançam ao mata-mata", groups: 4, qualifyPerGroup: 4, knockoutLegs: [1, 1, 1, 1], promotionSlots: 2, notes: "Referência simplificada para 37 clubes; estrutura real regional varia." },

  // Uruguay
  URU1: { kind: "round-robin", description: "Torneio Apertura · turno único · 15 rodadas", doubleRoundRobin: false, relegationSlots: 3, usesPromedios: true, notes: "Apenas Apertura simplificado; Intermedio/Clausura/tabela anual reais não simulados separadamente." },
  URU2: { kind: "round-robin", description: "Pontos corridos · turno único", doubleRoundRobin: false, promotionSlots: 3, relegationSlots: 2, notes: "Referência simplificada; playoffs de acesso reais não auto-aplicados." },
  URP1: { kind: "knockout-cup", description: "Copa nacional · mata-mata em jogo único", knockoutLegs: [1] },

  // Venezuela
  VZ1A: { kind: "league-knockout", description: "Fase regular turno único · 8 melhores ao mata-mata", qualifyTotal: 8, knockoutLegs: [1, 1, 1], relegationSlots: 2, notes: "Referência simplificada: quadrangulares reais modelados como mata-mata." },
  VN2A: { kind: "groups-knockout", description: "2 grupos · turno único · melhores ao mata-mata de acesso", groups: 2, qualifyPerGroup: 4, knockoutLegs: [1, 1, 1], promotionSlots: 2, relegationSlots: 2, notes: "Referência simplificada; estrutura real regional varia." },
};

export function getSaCompetitionFormat(competitionId: string): SaCompetitionFormat | undefined {
  return SA_COMPETITION_FORMATS[competitionId];
}

function participantsForSaCompetition(database: EditorDatabase, sourceCompetitionId: string, format: SaCompetitionFormat, season?: number) {
  const manifest = southAmerica2026Competitions.find((c) => c.id === sourceCompetitionId);
  if (season === 2026) {
    const roster = getReal2026Roster(sourceCompetitionId);
    if (roster) {
      const resolved = resolveRealRosterClubs(database, roster, manifest?.country);
      if (resolved.length >= 2) return seededOrder(resolved);
    }
  }

  const direct = database.clubs.filter((club) => club.sourceCompetitionId === sourceCompetitionId);
  if (direct.length >= 2) return seededOrder(direct);

  if (!manifest) return seededOrder(direct);

  if (format.kind === "knockout-cup") {
    const countryIds = new Set(southAmerica2026Competitions.filter((c) => c.country === manifest.country).map((c) => c.id));
    const byCountry = database.clubs.filter((club) => club.country === manifest.country && club.division === "Sem divisão nacional");
    const inCupRoster = byCountry.filter((club) => club.transfermarkt?.cupCompetitionIds?.includes(sourceCompetitionId));
    if (inCupRoster.length >= 2) return seededOrder(inCupRoster);
    const assigned = byCountry.filter((club) => club.sourceCompetitionId && countryIds.has(club.sourceCompetitionId));
    return seededOrder(assigned.length >= 2 ? assigned : byCountry);
  }

  // League fallback: legacy clubs in same country with no sourceCompetitionId.
  const legacy = database.clubs.filter((club) => club.country === manifest.country && club.division === "Sem divisão nacional" && !club.sourceCompetitionId);
  return seededOrder(legacy);
}

export function buildSaTournament(database: EditorDatabase, season: number, competitionId: string, competitionName: string, sourceCompetitionId: string, managerClubId?: string): { registration: SaTournamentRegistration; fixtures: SeasonFixture[] } | null {
  const format = SA_COMPETITION_FORMATS[sourceCompetitionId];
  if (!format) return null;
  let clubs = participantsForSaCompetition(database, sourceCompetitionId, format, season);
  if (managerClubId && !clubs.some((club) => club.id === managerClubId)) {
    const managed = database.clubs.find((club) => club.id === managerClubId);
    if (managed) clubs = seededOrder([...clubs, managed]);
  }
  if (clubs.length < 2) return null;

  const type: SeasonCompetitionType = format.kind === "knockout-cup" ? "cup" : "league";
  const base = { season, competitionId, competitionName, type };
  const groups: { name: string; clubIds: string[] }[] = [];
  let fixtures: SeasonFixture[] = [];

  if (format.kind === "round-robin") {
    groups.push({ name: "Tabela", clubIds: clubs.map((c) => c.id) });
    fixtures = buildRoundRobinFixtures({ ...base, clubs, type: "league", doubleRoundRobin: !!format.doubleRoundRobin, stage: "groups" });
  } else if (format.kind === "groups-knockout") {
    const real = season === 2026 ? getReal2026Groups(competitionId) ?? getReal2026Groups(`league:${sourceCompetitionId}`) : null;
    const resolvedReal = real ? resolveRealGroups(database, real) : null;
    const useReal = resolvedReal && resolvedReal.length > 0 && resolvedReal.every((g) => g.clubIds.length > 0) && (!managerClubId || resolvedReal.some((g) => g.clubIds.includes(managerClubId)));
    if (useReal) {
      for (const g of resolvedReal!) {
        const groupClubs = g.clubIds
          .map((id) => {
            const c = clubs.find((x) => x.id === id) ?? database.clubs.find((x) => x.id === id);
            return c ? { id: c.id, name: c.name } : null;
          })
          .filter((c): c is { id: string; name: string } => !!c);
        groups.push({ name: g.name, clubIds: groupClubs.map((c) => c.id) });
        fixtures.push(...buildRoundRobinFixtures({ ...base, clubs: groupClubs, type: "league", doubleRoundRobin: !!format.doubleRoundRobin, stage: "groups", groupName: g.name }));
      }
    } else {
      const groupCount = Math.max(1, Math.min(format.groups ?? 2, clubs.length));
      const split = splitGroups(clubs, groupCount);
      split.forEach((groupClubs, index) => {
        const name = `Grupo ${String.fromCharCode(65 + index)}`;
        groups.push({ name, clubIds: groupClubs.map((c) => c.id) });
        fixtures.push(...buildRoundRobinFixtures({ ...base, clubs: groupClubs, type: "league", doubleRoundRobin: !!format.doubleRoundRobin, stage: "groups", groupName: name }));
      });
    }
    const lastGroupRound = Math.max(0, ...fixtures.map((f) => f.competitionRound));
    const qualifyPerGroup = format.qualifyPerGroup ?? 2;
    const groupCountUsed = groups.length;
    const totalQualifiers = Math.min(clubs.length, qualifyPerGroup * groupCountUsed);
    const firstRoundPairs = Math.max(1, pairCount(totalQualifiers));
    const defaultLegs = Array.from({ length: Math.max(1, Math.ceil(Math.log2(Math.max(2, firstRoundPairs * 2)))) }, () => 1);
    fixtures.push(...buildKnockoutFixtures({
      season, competitionId, competitionName, type: "league", roundOffset: lastGroupRound + 1,
      legs: format.knockoutLegs?.length ? format.knockoutLegs : defaultLegs, firstRoundPairs,
    }));
  } else if (format.kind === "league-knockout") {
    groups.push({ name: "Tabela", clubIds: clubs.map((c) => c.id) });
    fixtures = buildRoundRobinFixtures({ ...base, clubs, type: "league", doubleRoundRobin: !!format.doubleRoundRobin, stage: "groups" });
    const lastGroupRound = Math.max(0, ...fixtures.map((f) => f.competitionRound));
    const qualifyTotal = Math.min(clubs.length, format.qualifyTotal ?? 8);
    const firstRoundPairs = Math.max(1, pairCount(qualifyTotal));
    const defaultLegs = Array.from({ length: Math.max(1, Math.ceil(Math.log2(Math.max(2, firstRoundPairs * 2)))) }, () => 1);
    fixtures.push(...buildKnockoutFixtures({
      season, competitionId, competitionName, type: "league", roundOffset: lastGroupRound + 1,
      legs: format.knockoutLegs?.length ? format.knockoutLegs : defaultLegs, firstRoundPairs,
    }));
  } else if (format.kind === "knockout-cup") {
    groups.push({ name: "Copa", clubIds: clubs.map((c) => c.id) });
    fixtures = buildCupFixtures({ clubs, season, competitionId, competitionName, managerClubId });
  }

  const registration: SaTournamentRegistration = {
    engine: "sa",
    competitionId,
    groups,
    incomplete: [],
    format,
  };

  return { registration, fixtures };
}

type StandingRow = { clubId: string; club: string; played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number; points: number };

function localStandings(fixtures: SeasonFixture[], competitionId: string, clubIds?: string[], stage: SeasonFixture["stage"] = "groups"): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  const ensure = (clubId: string, club: string) => {
    let row = rows.get(clubId);
    if (!row) { row = { clubId, club, played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, points: 0 }; rows.set(clubId, row); }
    return row;
  };
  for (const f of fixtures.filter((item) => item.competitionId === competitionId && (!item.stage || item.stage === stage))) {
    ensure(f.homeClubId, f.home); ensure(f.awayClubId, f.away);
    if (f.status !== "played" || f.homeScore === undefined || f.awayScore === undefined) continue;
    const home = ensure(f.homeClubId, f.home); const away = ensure(f.awayClubId, f.away);
    home.played++; away.played++; home.goalsFor += f.homeScore; home.goalsAgainst += f.awayScore; away.goalsFor += f.awayScore; away.goalsAgainst += f.homeScore;
    if (f.homeScore > f.awayScore) { home.wins++; home.points += 3; away.losses++; }
    else if (f.homeScore < f.awayScore) { away.wins++; away.points += 3; home.losses++; }
    else { home.draws++; away.draws++; home.points++; away.points++; }
  }
  return [...rows.values()]
    .filter((r) => !clubIds || clubIds.includes(r.clubId))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || (b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst) || b.goalsFor - a.goalsFor || a.club.localeCompare(b.club, "pt-BR"));
}

function saKnockoutWinner(fixtures: SeasonFixture[]): string | undefined {
  if (!fixtures.length || fixtures.some((f) => f.status !== "played")) return undefined;
  const last = fixtures.slice().sort((a, b) => (a.leg ?? 1) - (b.leg ?? 1)).at(-1)!;
  let home = 0, away = 0;
  for (const f of fixtures) {
    home += f.homeClubId === last.homeClubId ? (f.homeScore ?? 0) : (f.awayScore ?? 0);
    away += f.homeClubId === last.homeClubId ? (f.awayScore ?? 0) : (f.homeScore ?? 0);
  }
  if (home > away) return last.homeClubId;
  if (away > home) return last.awayClubId;
  return last.winnerClubId;
}

function deterministicPick(id: string): number {
  let seed = 2166136261;
  for (const c of id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  return (seed >>> 0) / 0xffffffff;
}

function fillSlot(f: SeasonFixture, homeId: string, awayId: string, names: Map<string, string>) {
  f.homeClubId = homeId; f.awayClubId = awayId;
  f.home = names.get(homeId) ?? "A definir"; f.away = names.get(awayId) ?? "A definir";
  if (f.status !== "played" && f.status !== "cancelled") f.status = "scheduled";
}

function pairBySeed(ids: string[]): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i < Math.floor(ids.length / 2); i++) pairs.push([ids[i], ids[ids.length - 1 - i]]);
  return pairs;
}

export function advanceSaTournaments(fixtures: SeasonFixture[], registrations: SaTournamentRegistration[], clubNames: Map<string, string>): SeasonFixture[] {
  const next = fixtures.map((f) => ({ ...f }));
  const byId = new Map(next.map((f) => [f.id, f]));

  // Resolve knockout shootout winners deterministically when aggregate is tied and no winnerClubId.
  for (const last of next.filter((f) => f.stage === "knockout" && f.status === "played")) {
    const tie = next.filter((f) => f.competitionId === last.competitionId && f.stage === "knockout" && f.knockoutStage === last.knockoutStage && f.tieIndex === last.tieIndex);
    if (tie.some((f) => f.status !== "played") || last.leg !== Math.max(...tie.map((f) => f.leg ?? 1))) continue;
    const agg = tie.reduce((sum, f) => sum + (f.homeClubId === last.homeClubId ? (f.homeScore ?? 0) - (f.awayScore ?? 0) : (f.awayScore ?? 0) - (f.homeScore ?? 0)), 0);
    const decider = byId.get(last.id)!;
    if (agg > 0) decider.winnerClubId = last.homeClubId;
    else if (agg < 0) decider.winnerClubId = last.awayClubId;
    else if (!decider.winnerClubId) decider.winnerClubId = deterministicPick(`${last.id}|penalties`) < 0.5 ? last.homeClubId : last.awayClubId;
  }

  for (const reg of registrations) {
    const comp = next.filter((f) => f.competitionId === reg.competitionId);
    const format = reg.format;
    const groups = comp.filter((f) => f.stage === "groups");
    const groupsDone = groups.length > 0 && groups.every((f) => f.status === "played");

    if (format.kind === "round-robin") {
      // No knockout progression. Promotion/relegation are metadata-only guardrails.
      continue;
    }

    if ((format.kind === "groups-knockout" || format.kind === "league-knockout") && groupsDone) {
      let qualified: string[] = [];
      if (format.kind === "groups-knockout") {
        const groupCount = Math.max(1, format.groups ?? 2);
        for (let i = 0; i < groupCount; i++) {
          const name = `Grupo ${String.fromCharCode(65 + i)}`;
          const groupClubIds = reg.groups.find((g) => g.name === name)?.clubIds;
          const table = localStandings(next, reg.competitionId, groupClubIds, "groups");
          qualified.push(...table.slice(0, format.qualifyPerGroup ?? 2).map((r) => r.clubId));
        }
      } else {
        qualified = localStandings(next, reg.competitionId, undefined, "groups").slice(0, format.qualifyTotal ?? 8).map((r) => r.clubId);
      }
      qualified = qualified.filter(Boolean);

      const ko = comp.filter((f) => f.stage === "knockout").sort((a, b) => (a.knockoutStage ?? 0) - (b.knockoutStage ?? 0) || (a.tieIndex ?? 0) - (b.tieIndex ?? 0) || (a.leg ?? 1) - (b.leg ?? 1));
      const stages = [...new Set(ko.map((f) => f.knockoutStage ?? 0))].sort((a, b) => a - b);
      for (const stage of stages) {
        const stageSlots = ko.filter((f) => (f.knockoutStage ?? 0) === stage);
        let pairs: [string, string][] = [];
        if (stage === stages[0]) {
          pairs = pairBySeed(qualified);
        } else {
          const prev = stages[stages.indexOf(stage) - 1];
          const prevSlots = ko.filter((f) => (f.knockoutStage ?? 0) === prev);
          const tieIndexes = [...new Set(prevSlots.map((f) => f.tieIndex ?? 0))].sort((a, b) => a - b);
          const winners = tieIndexes.map((ti) => saKnockoutWinner(prevSlots.filter((f) => (f.tieIndex ?? 0) === ti)));
          if (winners.some((w) => !w)) break;
          for (let i = 0; i + 1 < winners.length; i += 2) pairs.push([winners[i]!, winners[i + 1]!]);
        }
        for (const slot of stageSlots) {
          if (slot.status !== "locked") continue;
          const pair = pairs[slot.tieIndex ?? 0];
          if (!pair?.[0] || !pair[1]) continue;
          const legs = [...new Set(stageSlots.filter((f) => f.tieIndex === slot.tieIndex).map((f) => f.leg ?? 1))].sort((a, b) => a - b);
          const [h, a] = legs.length === 2 && slot.leg === 1 ? [pair[1], pair[0]] : [pair[0], pair[1]];
          fillSlot(slot, h, a, clubNames);
        }
        if (stageSlots.some((f) => f.status !== "played")) break;
      }
    }

    if (format.kind === "knockout-cup") {
      const ko = comp.filter((f) => f.stage === "knockout").sort((a, b) => (a.knockoutStage ?? 0) - (b.knockoutStage ?? 0) || (a.tieIndex ?? 0) - (b.tieIndex ?? 0) || (a.leg ?? 1) - (b.leg ?? 1));
      const stages = [...new Set(ko.map((f) => f.knockoutStage ?? 0))].sort((a, b) => a - b);
      for (let s = 1; s < stages.length; s++) {
        const prev = stages[s - 1];
        const prevSlots = ko.filter((f) => (f.knockoutStage ?? 0) === prev);
        const tieIndexes = [...new Set(prevSlots.map((f) => f.tieIndex ?? 0))].sort((a, b) => a - b);
        const winners = tieIndexes.map((ti) => saKnockoutWinner(prevSlots.filter((f) => (f.tieIndex ?? 0) === ti)));
        if (winners.some((w) => !w)) continue;
        const stageSlots = ko.filter((f) => (f.knockoutStage ?? 0) === stages[s]);
        for (let i = 0; i + 1 < winners.length; i += 2) {
          const targetTie = Math.floor(i / 2);
          const target = stageSlots.filter((f) => (f.tieIndex ?? 0) === targetTie).sort((a, b) => (a.leg ?? 1) - (b.leg ?? 1));
          for (const slot of target) {
            if (slot.status === "played" || slot.status === "cancelled") continue;
            const h = winners[i]!; const a = winners[i + 1]!;
            if (slot.homeClubId !== h || slot.awayClubId !== a || slot.home !== (clubNames.get(h) ?? slot.home) || slot.away !== (clubNames.get(a) ?? slot.away)) {
              fillSlot(slot, h, a, clubNames);
            }
          }
        }
      }
      // Cup: unlock manager next round if manager won.
      // (handled by season completeCareerFixture generic cup logic, but SA cups use knockout stage - we also handle here)
    }
  }
  return next;
}
