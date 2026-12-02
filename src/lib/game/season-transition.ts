import type { CareerSave, EditorDatabase } from "./editor-data";
import type { CareerSeason, CompetitionStanding, SeasonFixture } from "./season";
import { getCompetitionStandings, createCareerSeason, nextCareerFixture, completeCareerFixture } from "./season";
import { southAmerica2026Competitions } from "../importer/transfermarkt-regions";
import { SA_COMPETITION_FORMATS, buildSaTournament } from "./sa-formats";
import { deriveContinentalQualification, type ContinentalQualification } from "./continental";
import { closeCareerSeason, auditSeason } from "./simulation/season-lifecycle";

export type SaPromotionRelegationResult = {
  season: number;
  promoted: { clubId: string; from: string; to: string }[];
  relegated: { clubId: string; from: string; to: string }[];
  notes: string[];
};

function competitionFixtures(season: CareerSeason, competitionId: string): SeasonFixture[] {
  return season.fixtures.filter((f) => f.competitionId === competitionId);
}

function playedStandings(fixtures: SeasonFixture[], competitionId: string, clubIds?: string[], stage: SeasonFixture["stage"] = "groups"): CompetitionStanding[] {
  return getCompetitionStandings(fixtures, competitionId, clubIds, stage);
}

function knockoutWinner(fixtures: SeasonFixture[]): string | null {
  if (!fixtures.length) return null;
  const legs = [...fixtures].sort((a, b) => (a.leg ?? 1) - (b.leg ?? 1));
  if (legs.some((f) => f.status !== "played")) return null;
  const last = legs[legs.length - 1];
  if (last.winnerClubId) return last.winnerClubId;
  const clubA = last.homeClubId;
  const clubB = last.awayClubId;
  let a = 0, b = 0;
  for (const f of legs) {
    if (f.homeClubId === clubA) { a += f.homeScore ?? 0; b += f.awayScore ?? 0; }
    else { a += f.awayScore ?? 0; b += f.homeScore ?? 0; }
  }
  if (a > b) return clubA;
  if (b > a) return clubB;
  return null;
}

export function getSaCompetitionWinner(season: CareerSeason, sourceCompetitionId: string): string | null {
  const compId = findCompetitionIdForSource(season, sourceCompetitionId);
  if (!compId) return null;
  const fixtures = competitionFixtures(season, compId);
  const ko = fixtures.filter((f) => f.stage === "knockout" || f.knockoutStage !== undefined);
  if (ko.length) {
    const maxStage = Math.max(...ko.map((f) => f.knockoutStage ?? 0));
    const final = ko.filter((f) => (f.knockoutStage ?? 0) === maxStage);
    return knockoutWinner(final);
  }
  const groups = fixtures.filter((f) => f.stage === "groups" || !f.stage);
  if (!groups.length) return null;
  if (groups.some((f) => f.status !== "played")) return null;
  const table = playedStandings(fixtures, compId);
  return table[0]?.clubId ?? null;
}

function findCompetitionIdForSource(season: CareerSeason, sourceCompetitionId: string): string | null {
  const fixture = season.fixtures.find((f) => f.competitionId.includes(`:${sourceCompetitionId}`) || f.competitionId.endsWith(sourceCompetitionId));
  if (fixture) return fixture.competitionId;
  const reg = season.tournaments?.find((t) => t.competitionId.includes(`:${sourceCompetitionId}`) || t.competitionId.endsWith(sourceCompetitionId));
  return reg?.competitionId ?? null;
}

function relegationRanking(season: CareerSeason, sourceCompetitionId: string): string[] {
  const compId = findCompetitionIdForSource(season, sourceCompetitionId);
  if (!compId) return [];
  const fixtures = competitionFixtures(season, compId);
  const groups = fixtures.filter((f) => f.stage === "groups" || !f.stage);
  if (!groups.length) return [];
  // For groups+knockout, rank by overall group-phase points across groups.
  const clubIds = [...new Set(groups.flatMap((f) => [f.homeClubId, f.awayClubId]))];
  const table = getCompetitionStandings(fixtures, compId, clubIds, "groups");
  // worst to best? we want bottom for relegation. Return best-to-worst order.
  return table.map((r) => r.clubId);
}

function promotionRanking(season: CareerSeason, sourceCompetitionId: string): string[] {
  // promotion from lower division: top of table, but if knockout, winner/promoted come from final/winner.
  const compId = findCompetitionIdForSource(season, sourceCompetitionId);
  if (!compId) return [];
  const fixtures = competitionFixtures(season, compId);
  const ko = fixtures.filter((f) => f.stage === "knockout" || f.knockoutStage !== undefined);
  const groups = fixtures.filter((f) => f.stage === "groups" || !f.stage);
  const table = groups.length ? getCompetitionStandings(fixtures, compId, undefined, "groups") : [];
  if (!ko.length) return table.map((r) => r.clubId);

  const maxStage = Math.max(...ko.map((f) => f.knockoutStage ?? 0));
  // Build ranking: final winner, final loser, semifinal losers by table, etc.
  const byStage = new Map<number, SeasonFixture[]>();
  for (const f of ko) byStage.set(f.knockoutStage ?? 0, [...(byStage.get(f.knockoutStage ?? 0) ?? []), f]);
  const stages = [...byStage.keys()].sort((a, b) => b - a); // final first
  const ranking: string[] = [];
  for (const stage of stages) {
    const stageFixtures = byStage.get(stage) ?? [];
    const tieIndexes = [...new Set(stageFixtures.map((f) => f.tieIndex ?? 0))];
    for (const ti of tieIndexes) {
      const tie = stageFixtures.filter((f) => (f.tieIndex ?? 0) === ti);
      const winner = knockoutWinner(tie);
      if (!winner) continue;
      const loser = tie[0].homeClubId === winner ? tie[0].awayClubId : tie[0].homeClubId;
      if (stage === maxStage) { if (!ranking.includes(winner)) ranking.push(winner); if (!ranking.includes(loser)) ranking.push(loser); }
      else { if (!ranking.includes(loser)) ranking.push(loser); }
    }
  }
  // append remaining by table order
  for (const row of table) if (!ranking.includes(row.clubId)) ranking.push(row.clubId);
  return ranking;
}

export function computeSaPromotionRelegation(season: CareerSeason, database: EditorDatabase): SaPromotionRelegationResult {
  void database;
  const result: SaPromotionRelegationResult = { season: season.season, promoted: [], relegated: [], notes: [] };
  const byCountry = new Map<string, typeof southAmerica2026Competitions>();
  for (const comp of southAmerica2026Competitions) {
    if (comp.type !== "league") continue;
    byCountry.set(comp.country, [...(byCountry.get(comp.country) ?? []), comp]);
  }

  // Extend season with background-simulated SA competitions missing from the season (needed for promotion/relegation).
  let extendedSeason = season;
  const extraFixtures: SeasonFixture[] = [];
  for (const [, comps] of byCountry) {
    for (const comp of comps) {
      if (findCompetitionIdForSource(extendedSeason, comp.id)) continue;
      const format = SA_COMPETITION_FORMATS[comp.id];
      if (!format) continue;
      const compId = `league:${comp.country}:${comp.id}`;
      const built = buildSaTournament(database, season.season, compId, comp.name, comp.id);
      if (!built) continue;
      let simSeason: CareerSeason = { ...season, fixtures: built.fixtures, tournaments: [...(season.tournaments ?? []), built.registration as unknown as NonNullable<CareerSeason["tournaments"]>[number]] };
      for (let guard = 0; guard < 20000; guard++) {
        const due = simSeason.fixtures.filter((f) => f.status === "scheduled").sort((a, b) => (a.scheduledDate ?? "").localeCompare(b.scheduledDate ?? "") || a.calendarRound - b.calendarRound)[0];
        if (!due) break;
        simSeason = completeCareerFixture(simSeason, due.id, { home: 1, away: 0, playerContributions: [] }, database);
      }
      extraFixtures.push(...simSeason.fixtures);
      result.notes.push(`${comp.name}: simulado em background para cálculo de acesso/rebaixamento.`);
    }
  }
  if (extraFixtures.length) extendedSeason = { ...season, fixtures: [...season.fixtures, ...extraFixtures] };

  for (const [, comps] of byCountry) {
    const tiers = [...comps].sort((a, b) => a.tier - b.tier);
    for (let i = 0; i < tiers.length; i++) {
      const comp = tiers[i];
      const format = SA_COMPETITION_FORMATS[comp.id];
      if (!format) continue;
      const compId = findCompetitionIdForSource(extendedSeason, comp.id);
      if (!compId) { result.notes.push(`${comp.name}: sem fixtures na temporada, promoção/rebaixamento não aplicado.`); continue; }
      const fixtures = competitionFixtures(extendedSeason, compId);
      const played = fixtures.filter((f) => f.status === "played");
      if (played.length === 0) { result.notes.push(`${comp.name}: sem partidas jogadas.`); continue; }
      if (fixtures.some((f) => f.status === "scheduled" || f.status === "locked")) {
        result.notes.push(`${comp.name}: temporada incompleta, promoção/rebaixamento adiado.`);
        continue;
      }

      const relSlots = format.relegationSlots ?? 0;
      if (relSlots > 0) {
        const lower = tiers.find((t) => t.tier > comp.tier);
        if (lower) {
          const rank = relegationRanking(extendedSeason, comp.id);
          const relegated = rank.slice(-relSlots);
          for (const clubId of relegated) result.relegated.push({ clubId, from: comp.id, to: lower.id });
        } else {
          result.notes.push(`${comp.name}: rebaixamento configurado, mas sem divisão inferior no manifesto.`);
        }
      }

      const promSlots = format.promotionSlots ?? 0;
      if (promSlots > 0) {
        const upper = [...tiers].reverse().find((t) => t.tier < comp.tier);
        if (upper) {
          const rank = promotionRanking(extendedSeason, comp.id);
          const promoted = rank.slice(0, promSlots);
          for (const clubId of promoted) result.promoted.push({ clubId, from: comp.id, to: upper.id });
        }
      }

      if (format.usesPromedios) {
        result.notes.push(`${comp.name}: promedios reais simplificados — usada classificação da temporada atual.`);
      }
    }
  }

  // Deduplicate: if a club is both promoted and relegated (shouldn't happen), keep neither.
  const promotedIds = new Set(result.promoted.map((p) => p.clubId));
  const relegatedIds = new Set(result.relegated.map((p) => p.clubId));
  for (const id of promotedIds) {
    if (relegatedIds.has(id)) {
      result.promoted = result.promoted.filter((p) => p.clubId !== id);
      result.relegated = result.relegated.filter((p) => p.clubId !== id);
      result.notes.push(`Clube ${id}: promoção e rebaixamento conflitantes ignorados.`);
    }
  }
  return result;
}

export function applySaPromotionRelegation(database: EditorDatabase, changes: SaPromotionRelegationResult): EditorDatabase {
  const byClub = new Map<string, { to: string; tier: number }>();
  for (const r of changes.relegated) {
    const comp = southAmerica2026Competitions.find((c) => c.id === r.to);
    if (comp) byClub.set(r.clubId, { to: r.to, tier: comp.tier });
  }
  for (const p of changes.promoted) {
    const comp = southAmerica2026Competitions.find((c) => c.id === p.to);
    if (comp) byClub.set(p.clubId, { to: p.to, tier: comp.tier });
  }
  if (byClub.size === 0) return database;
  return {
    ...database,
    clubs: database.clubs.map((club) => {
      const change = byClub.get(club.id);
      if (!change) return club;
      return {
        ...club,
        sourceCompetitionId: change.to,
        sourceCompetitionTier: change.tier,
        transfermarkt: club.transfermarkt ? { ...club.transfermarkt, sourceCompetitionId: change.to } : club.transfermarkt,
      };
    }),
  };
}

export type SeasonTransitionResult = {
  save: CareerSave;
  database: EditorDatabase;
  qualification: ContinentalQualification;
  promotionRelegation: SaPromotionRelegationResult;
  nextSeason: CareerSeason;
};

export function startNextCareerSeason(save: CareerSave, database: EditorDatabase, command: { operationId: string; expectedRevision: number; fromDate: string }): SeasonTransitionResult {
  const current = save.progress?.competitionSeason;
  if (!current) throw new Error("Carreira sem temporada ativa.");
  const audit = auditSeason(current, database, save.inGameDate);
  if (audit.issues.length) throw new Error(`Temporada atual não encerrada: ${audit.issues[0].detail}`);

  const closed = closeCareerSeason(save, database, command);
  const pr = computeSaPromotionRelegation(current, database);
  const nextDb = applySaPromotionRelegation(database, pr);
  const nextYear = current.season + 1;
  const qualification = deriveContinentalQualification(nextDb, nextYear, current, closed);

  const nextSeason = createCareerSeason(nextDb, closed.clubId, nextYear, current.scope ?? "career", { previousSeason: current, save: closed });
  if (!nextSeason) throw new Error("Não foi possível criar a próxima temporada com os clubes atuais.");
  const firstFixture = nextCareerFixture(nextSeason);
  if (!firstFixture) throw new Error("Próxima temporada criada sem partidas jogáveis.");

  const nextSave: CareerSave = {
    ...closed,
    inGameDate: firstFixture.scheduledDate ?? `${nextYear}-01-15`,
    round: 1,
    updatedAt: new Date().toISOString(),
    progress: {
      ...closed.progress!,
      competitionSeason: nextSeason,
      round: 1,
      page: "hub",
      matchPreparation: undefined,
      activeFixtureId: firstFixture.id,
      matchRunning: false,
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      events: [],
      detailOpen: false,
      halftimeWaiting: false,
    },
  };

  return { save: nextSave, database: nextDb, qualification, promotionRelegation: pr, nextSeason };
}
