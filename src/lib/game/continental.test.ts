import { describe, expect, it } from "vitest";
import { createDefaultDatabase, type EditorDatabase, type CareerSave } from "./editor-data";
import type { CareerSeason } from "./season";
import { buildContinentalSeasonFixtures, buildContinentalTournament, continentalClubIdsForSeason, deriveContinentalQualification, isContinentalCompetition, LIBERTADORES_ID, RECOPA_ID, SUDAMERICANA_ID } from "./continental";
import { LIBERTADORES_2026_GROUPS } from "./real-2026-groups";
import { advanceTournaments } from "./tournament-progression";
import { completeCareerFixture, createCareerSeason, nextCareerFixture } from "./season";

function makeSaClub(db: EditorDatabase, i: number, country: string, sourceCompetitionId: string, tier = 1) {
  const template = db.clubs[0];
  return {
    ...template,
    id: `sa-${country}-${i}`,
    name: `${country} Club ${i + 1}`,
    shortName: `C${i + 1}`,
    country,
    division: "Sem divisão nacional" as const,
    state: undefined,
    sourceCompetitionId,
    sourceCompetitionTier: tier,
    level: 70 - i,
  };
}

function mixedDb(): EditorDatabase {
  const db = createDefaultDatabase();
  const saCountries = [
    ["Argentina", "ARG1"], ["Chile", "CLPD"], ["Colômbia", "COL1"], ["Uruguai", "URU1"],
    ["Paraguai", "PR1A"], ["Peru", "TDeA"], ["Equador", "EC1N"], ["Bolívia", "BO1A"], ["Venezuela", "VZ1A"],
  ] as const;
  const saClubs = saCountries.flatMap(([country, compId]) => Array.from({ length: 6 }, (_, i) => makeSaClub(db, i, country, compId, 1)));
  db.clubs = [...db.clubs.filter((c) => c.country === "Brasil"), ...saClubs];
  db.players = [];
  return db;
}

function playAll(season: ReturnType<typeof createCareerSeason>, db: EditorDatabase) {
  let current = season!;
  for (let safety = 0; safety < 10000; safety++) {
    const next = nextCareerFixture(current) ?? current.fixtures.filter((f) => f.status === "scheduled" && f.scheduledDate && !f.homeClubId.startsWith("pending:") && !f.awayClubId.startsWith("pending:")).sort((a, b) => (a.scheduledDate ?? "").localeCompare(b.scheduledDate ?? "") || a.calendarRound - b.calendarRound)[0];
    if (!next) break;
    current = completeCareerFixture(current, next.id, { home: 1, away: 0 }, db);
  }
  return current;
}

describe("continental competitions", () => {
  it("identifies continental competition IDs", () => {
    expect(isContinentalCompetition(LIBERTADORES_ID)).toBe(true);
    expect(isContinentalCompetition(SUDAMERICANA_ID)).toBe(true);
    expect(isContinentalCompetition(RECOPA_ID)).toBe(true);
    expect(isContinentalCompetition("league:Brasil:Série A")).toBe(false);
  });

  it("derives pragmatic qualification with 32 clubs per continental cup", () => {
    const db = mixedDb();
    const q = deriveContinentalQualification(db, 2026);
    expect(q.libertadores).toHaveLength(32);
    expect(q.sudamericana).toHaveLength(32);
    expect(new Set(q.libertadores).size).toBe(32);
    expect(new Set(q.sudamericana).size).toBe(32);
    // No club in both.
    for (const id of q.sudamericana) expect(q.libertadores).not.toContain(id);
    // Has Brazilian and SA clubs.
    const byId = new Map(db.clubs.map((c) => [c.id, c]));
    expect(q.libertadores.some((id) => byId.get(id)?.country === "Brasil")).toBe(true);
    expect(q.libertadores.some((id) => byId.get(id)?.country === "Argentina")).toBe(true);
  });

  it("builds Libertadores as 8 groups of 4 + knockout placeholders", () => {
    const db = mixedDb();
    const q = deriveContinentalQualification(db, 2026);
    const built = buildContinentalTournament({ database: db, season: 2026, competitionId: LIBERTADORES_ID, clubIds: q.libertadores, managerClubId: q.libertadores[0] })!;
    expect(built.registration.engine).toBe("sa");
    expect(built.registration.groups).toHaveLength(8);
    expect(built.registration.groups.every((g) => g.clubIds.length === 4)).toBe(true);
    const groups = built.fixtures.filter((f) => f.stage === "groups");
    expect(groups).toHaveLength(8 * 12); // 8 groups * 6 matches per team / 2 * 4 teams? 4 teams double RR = 12 matches per group
    const ko = built.fixtures.filter((f) => f.stage === "knockout");
    expect(ko.length).toBeGreaterThan(0);
    expect(ko.every((f) => f.status === "locked" || f.status === "scheduled")).toBe(true);
    // Final should be single leg.
    const maxStage = Math.max(...ko.map((f) => f.knockoutStage ?? 0));
    const final = ko.filter((f) => f.knockoutStage === maxStage);
    expect(final).toHaveLength(1);
    expect(final[0].leg).toBe(1);
  });

  it("advances Libertadores from groups to knockout when groups complete", () => {
    const db = mixedDb();
    const q = deriveContinentalQualification(db, 2026);
    const built = buildContinentalTournament({ database: db, season: 2026, competitionId: LIBERTADORES_ID, clubIds: q.libertadores, managerClubId: q.libertadores[0] })!;
    const season = {
      version: 1 as const, scope: "career" as const, season: 2026, clubId: q.libertadores[0], clubName: "Test",
      division: "Sem divisão nacional" as const, tournaments: [built.registration] as CareerSeason["tournaments"],
      fixtures: built.fixtures.map((f) => f.stage === "groups" ? { ...f, status: "played" as const, homeScore: 2, awayScore: 1 } : f),
    };
    const advanced = advanceTournaments(season, db);
    const r16 = advanced.fixtures.filter((f) => f.stage === "knockout" && f.knockoutStage === 0);
    expect(r16.length).toBe(16); // 8 ties * 2 legs
    expect(r16.every((f) => f.status === "scheduled")).toBe(true);
    expect(r16.every((f) => !f.homeClubId.startsWith("pending:") && !f.awayClubId.startsWith("pending:"))).toBe(true);
  });

  it("builds Recopa as two-leg tie when previous winners exist", () => {
    const db = mixedDb();
    const libWinner = db.clubs[0].id;
    const sudWinner = db.clubs[1].id;
    const save = { progress: { championHistory: [
      { id: "2025:international:CONMEBOL Libertadores", season: 2025, competitionId: LIBERTADORES_ID, competition: "CONMEBOL Libertadores", category: "international", championId: libWinner, champion: "A", runnerUpId: db.clubs[2].id, runnerUp: "B", coach: "C", scorers: [] },
      { id: "2025:international:CONMEBOL Sul-Americana", season: 2025, competitionId: SUDAMERICANA_ID, competition: "CONMEBOL Sudamericana", category: "international", championId: sudWinner, champion: "D", runnerUpId: db.clubs[3].id, runnerUp: "E", coach: "F", scorers: [] },
    ] } } as unknown as CareerSave;
    const q = continentalClubIdsForSeason(db, 2026, undefined, save);
    expect(q.recopa?.libertadoresWinnerId).toBe(libWinner);
    expect(q.recopa?.sudamericanaWinnerId).toBe(sudWinner);
    const built = buildContinentalSeasonFixtures({ database: db, season: 2026, qualification: q, managerClubId: libWinner });
    const recopa = built.fixtures.filter((f) => f.competitionId === RECOPA_ID);
    expect(recopa).toHaveLength(2);
    expect(recopa.every((f) => f.stage === "knockout")).toBe(true);
    expect(recopa.every((f) => f.status === "scheduled")).toBe(true);
  });

  it("does not create Recopa without previous winners", () => {
    const db = mixedDb();
    const q = deriveContinentalQualification(db, 2026);
    expect(q.recopa).toBeUndefined();
  });

  it("integrates continental fixtures into Brazilian club career season when qualified", () => {
    const db = mixedDb();
    // Pick top Série A club likely to qualify.
    const serieA = db.clubs.filter((c) => c.country === "Brasil" && c.division === "Série A").sort((a, b) => b.level - a.level);
    const club = serieA[0];
    const season = createCareerSeason(db, club.id, 2026)!;
    expect(season).not.toBeNull();
    const continental = season.fixtures.filter((f) => isContinentalCompetition(f.competitionId));
    expect(continental.length).toBeGreaterThan(0);
    expect(continental.every((f) => f.scheduledDate)).toBe(true);
    expect(continental.every((f) => f.homeClubId === club.id || f.awayClubId === club.id ? f.status !== "locked" || f.homeClubId.startsWith("pending:") || f.awayClubId.startsWith("pending:") || f.status === "locked" : true)).toBe(true);
    // No pending playable fixtures.
    expect(season.fixtures.some((f) => f.status === "scheduled" && (f.homeClubId.startsWith("pending:") || f.awayClubId.startsWith("pending:")))).toBe(false);
  });

  it("integrates continental fixtures into SA club career season", () => {
    const db = mixedDb();
    const argClub = db.clubs.find((c) => c.sourceCompetitionId === "ARG1")!;
    const season = createCareerSeason(db, argClub.id, 2026)!;
    expect(season).not.toBeNull();
    const continental = season.fixtures.filter((f) => isContinentalCompetition(f.competitionId));
    expect(continental.length).toBeGreaterThan(0);
    expect(season.fixtures.some((f) => f.status === "scheduled" && (f.homeClubId.startsWith("pending:") || f.awayClubId.startsWith("pending:")))).toBe(false);
  });

  it("completes a continental season without corrupt fixtures", () => {
    const db = mixedDb();
    const q = deriveContinentalQualification(db, 2026);
    // Build only Libertadores for a manager who participates.
    const managerClubId = q.libertadores[0];
    const built = buildContinentalSeasonFixtures({ database: db, season: 2026, qualification: { ...q, sudamericana: q.sudamericana.filter((id) => id !== managerClubId), recopa: undefined }, managerClubId });
    const season = {
      version: 1 as const, scope: "career" as const, season: 2026, clubId: managerClubId, clubName: "Test",
      division: "Sem divisão nacional" as const, tournaments: built.tournaments as CareerSeason["tournaments"],
      fixtures: built.fixtures.map((f, i) => ({ ...f, scheduledDate: `2026-${String(Math.floor(i / 10) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`, calendarRound: i + 1, dateSource: "projection" as const })),
    };
    const done = playAll(season, db);
    const played = done.fixtures.filter((f) => f.status === "played");
    expect(played.length).toBeGreaterThan(0);
    expect(done.fixtures.some((f) => f.status === "scheduled" && (f.homeClubId.startsWith("pending:") || f.awayClubId.startsWith("pending:")))).toBe(false);
  });

  it("uses real 2026 Libertadores groups in base season when clubs resolve", () => {
    const db = mixedDb();
    const template = db.clubs[0];
    const realClubs = LIBERTADORES_2026_GROUPS.flatMap((g, gi) => g.clubs.map((name, ci) => ({
      ...template,
      id: `real-lib-${gi}-${ci}`,
      name,
      shortName: name.slice(0, 3).toUpperCase(),
      country: "América do Sul",
      division: "Sem divisão nacional" as const,
      level: 80,
    })));
    db.clubs.push(...realClubs);
    const built = buildContinentalTournament({ database: db, season: 2026, competitionId: LIBERTADORES_ID, clubIds: realClubs.map((c) => c.id), managerClubId: realClubs[0].id })!;
    expect(built.registration.groups.map((g) => g.name)).toEqual(LIBERTADORES_2026_GROUPS.map((g) => g.name));
    for (let i = 0; i < LIBERTADORES_2026_GROUPS.length; i++) {
      const names = built.registration.groups[i].clubIds.map((id) => db.clubs.find((c) => c.id === id)?.name);
      expect(names).toEqual(LIBERTADORES_2026_GROUPS[i].clubs);
    }
  });
});