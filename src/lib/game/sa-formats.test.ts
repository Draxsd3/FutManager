import { describe, expect, it } from "vitest";
import { createDefaultDatabase, type EditorDatabase } from "./editor-data";
import { southAmerica2026Competitions } from "../importer/transfermarkt-regions";
import { SA_COMPETITION_FORMATS, buildSaTournament, getSaCompetitionFormat } from "./sa-formats";
import { PLI3_2026_GROUPS, VN2A_2026_GROUPS, resolveRealGroups } from "./real-2026-groups";
import { advanceTournaments } from "./tournament-progression";
import { completeCareerFixture, createCareerSeason, getCompetitionStandings, nextCareerFixture, type CareerSeason } from "./season";

function saDb(sourceCompetitionId: string, count?: number): EditorDatabase {
  const db = createDefaultDatabase();
  const template = db.clubs[0];
  const comp = southAmerica2026Competitions.find((c) => c.id === sourceCompetitionId)!;
  const n = count ?? comp.expected;
  db.clubs = Array.from({ length: n }, (_, i) => ({
    ...template,
    id: `sa-${sourceCompetitionId}-${i}`,
    name: `${comp.country} Clube ${i + 1}`,
    shortName: `C${i + 1}`,
    country: comp.country,
    division: "Sem divisão nacional" as const,
    state: undefined,
    sourceCompetitionId,
    sourceCompetitionTier: comp.tier,
  }));
  db.players = [];
  return db;
}

function playAll(season: ReturnType<typeof createCareerSeason>, db: EditorDatabase) {
  let current = season!;
  for (let safety = 0; safety < 5000; safety++) {
    const next = nextCareerFixture(current) ?? current.fixtures.filter((f) => f.status === "scheduled" && f.scheduledDate && !f.homeClubId.startsWith("pending:") && !f.awayClubId.startsWith("pending:")).sort((a, b) => a.calendarRound - b.calendarRound)[0];
    if (!next) break;
    current = completeCareerFixture(current, next.id, { home: 1, away: 0 }, db);
  }
  return current;
}

describe("SA competition formats", () => {
  it("defines a format for every SA manifest competition", () => {
    for (const comp of southAmerica2026Competitions) {
      expect(getSaCompetitionFormat(comp.id), comp.id).toBeDefined();
      expect(SA_COMPETITION_FORMATS[comp.id].description.length).toBeGreaterThan(10);
    }
  });

  it("keeps the official 2026 groups for Venezuela and Peru", () => {
    const db = createDefaultDatabase();
    const template = db.clubs[0];
    const groups = [...VN2A_2026_GROUPS, ...PLI3_2026_GROUPS];
    const names = [...new Set(groups.flatMap((group) => group.clubs))];
    db.clubs = names.map((name, index) => ({
      ...template,
      id: `official-${index}`,
      name,
      shortName: name,
      country: index < new Set(VN2A_2026_GROUPS.flatMap((group) => group.clubs)).size ? "Venezuela" : "Peru",
      division: "Sem divisão nacional",
      state: undefined,
    }));
    db.players = [];

    const venezuela = resolveRealGroups(db, VN2A_2026_GROUPS);
    expect(venezuela.map((group) => group.clubIds.length)).toEqual([9, 8]);
    const peru = resolveRealGroups(db, PLI3_2026_GROUPS);
    expect(peru.map((group) => group.clubIds.length)).toEqual([9, 10, 9, 9]);
  });

  it("builds round-robin league (CHI Liga de Primera) with double round-robin", () => {
    const db = saDb("CLPD", 16);
    const built = buildSaTournament(db, 2026, "league:Chile:CLPD", "Liga de Primera", "CLPD", db.clubs[0].id)!;
    expect(built).not.toBeNull();
    expect(built.registration.engine).toBe("sa");
    const groups = built.fixtures.filter((f) => f.stage === "groups");
    expect(groups).toHaveLength(16 * 15); // 16 teams double round-robin = 240
    for (const club of db.clubs) {
      const games = groups.filter((f) => f.homeClubId === club.id || f.awayClubId === club.id);
      expect(games).toHaveLength(30);
      expect(games.filter((f) => f.homeClubId === club.id)).toHaveLength(15);
    }
    expect(groups.every((f) => f.status === "scheduled")).toBe(true);
  });

  it("builds groups+knockout (ARG Torneo Apertura) and advances to knockout", () => {
    const db = saDb("ARG1", 30);
    const built = buildSaTournament(db, 2026, "league:Argentina:ARG1", "Torneo Apertura", "ARG1", db.clubs[0].id)!;
    const groupFixtures = built.fixtures.filter((f) => f.stage === "groups");
    expect(groupFixtures.length).toBeGreaterThan(0);
    // 2 groups of 15, single round-robin = 15*14/2 * 2 = 210
    expect(groupFixtures).toHaveLength(210);
    const knockout = built.fixtures.filter((f) => f.stage === "knockout");
    expect(knockout.length).toBeGreaterThan(0);
    expect(knockout.every((f) => f.status === "locked")).toBe(true);

    // Play all group stage
    const season = {
      version: 1 as const, scope: "career" as const, season: 2026, clubId: db.clubs[0].id, clubName: db.clubs[0].name,
      division: "Sem divisão nacional" as const, tournaments: [built.registration] as CareerSeason["tournaments"], fixtures: built.fixtures.map((f) => f.stage === "groups" ? { ...f, status: "played" as const, homeScore: 1, awayScore: 0 } : f),
    };
    const advanced = advanceTournaments(season, db);
    const firstKo = advanced.fixtures.filter((f) => f.stage === "knockout" && f.knockoutStage === 0);
    expect(firstKo.length).toBe(8); // 16 qualifiers / 2 = 8 matches, single leg
    expect(firstKo.every((f) => f.status === "scheduled")).toBe(true);
    expect(firstKo.every((f) => !f.homeClubId.startsWith("pending:") && !f.awayClubId.startsWith("pending:"))).toBe(true);
  });

  it("builds league+knockout (COL1) and advances", () => {
    const db = saDb("COL1", 20);
    const built = buildSaTournament(db, 2026, "league:Colômbia:COL1", "Liga Dimayor", "COL1", db.clubs[0].id)!;
    const groups = built.fixtures.filter((f) => f.stage === "groups");
    expect(groups).toHaveLength(190); // 20 teams single round-robin
    const season = {
      version: 1 as const, scope: "career" as const, season: 2026, clubId: db.clubs[0].id, clubName: db.clubs[0].name,
      division: "Sem divisão nacional" as const, tournaments: [built.registration] as CareerSeason["tournaments"], fixtures: built.fixtures.map((f) => f.stage === "groups" ? { ...f, status: "played" as const, homeScore: 2, awayScore: 0 } : f),
    };
    const advanced = advanceTournaments(season, db);
    const firstKo = advanced.fixtures.filter((f) => f.stage === "knockout" && f.knockoutStage === 0);
    expect(firstKo.length).toBe(4);
    expect(firstKo.every((f) => f.status === "scheduled")).toBe(true);
  });

  it("builds knockout cup (Copa Argentina) with bracket progression", () => {
    const db = saDb("ARCA", 16);
    const built = buildSaTournament(db, 2026, "league:Argentina:ARCA", "Copa Argentina", "ARCA", db.clubs[0].id)!;
    const all = built.fixtures;
    expect(all.length).toBe(15); // 16-team single elim
    expect(all.every((f) => f.type === "cup")).toBe(true);
    const firstRound = all.filter((f) => f.competitionRound === 1);
    expect(firstRound).toHaveLength(8);
    expect(firstRound.some((f) => f.status === "scheduled")).toBe(true); // manager fixture
  });

  it("creates SA career season with real format and no pending playable fixtures", () => {
    const db = saDb("URU1", 16);
    const season = createCareerSeason(db, db.clubs[0].id, 2026)!;
    expect(season).not.toBeNull();
    expect(season.tournaments?.[0]?.engine).toBe("sa");
    const domestic = season.fixtures.filter((f) => f.competitionId === "league:Uruguai:URU1");
    expect(domestic).toHaveLength(120); // 16 teams single round-robin
    expect(season.fixtures.every((f) => f.scheduledDate)).toBe(true);
    expect(season.fixtures.some((f) => f.status === "scheduled" && (f.homeClubId.startsWith("pending:") || f.awayClubId.startsWith("pending:")))).toBe(false);
  });

  it("completes a full SA round-robin season without corrupting fixtures", () => {
    const db = saDb("CLPD", 8);
    const season = createCareerSeason(db, db.clubs[0].id, 2026)!;
    const done = playAll(season, db);
    const domesticPlayed = done.fixtures.filter((f) => f.status === "played" && f.competitionId === "league:Chile:CLPD");
    expect(domesticPlayed.length).toBe(8 * 7); // 8 teams double round-robin
    const table = getCompetitionStandings(done.fixtures, "league:Chile:CLPD");
    expect(table).toHaveLength(8);
    expect(table.reduce((s, r) => s + r.played, 0)).toBe(8 * 14); // 8 teams * 14 games each
  });

  it("SA cup progresses and completes without pending playable fixtures", () => {
    const db = saDb("BVC1", 8);
    const season = createCareerSeason(db, db.clubs[0].id, 2026)!;
    const done = playAll(season, db);
    expect(done.fixtures.every((f) => f.status !== "scheduled" || (!f.homeClubId.startsWith("pending:") && !f.awayClubId.startsWith("pending:")))).toBe(true);
    const played = done.fixtures.filter((f) => f.status === "played");
    expect(played.length).toBeGreaterThan(0);
    // Manager either won cup or was eliminated; no corrupt state.
    expect(done.fixtures.some((f) => f.status === "cancelled") || played.some((f) => f.roundLabel === "Final")).toBe(true);
  });
});
