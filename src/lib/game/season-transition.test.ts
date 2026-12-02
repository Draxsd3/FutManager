import { describe, expect, it } from "vitest";
import { createDefaultDatabase, type EditorDatabase, type CareerSave } from "./editor-data";
import { southAmerica2026Competitions } from "../importer/transfermarkt-regions";
import { createCareerSeason, completeCareerFixture, nextCareerFixture } from "./season";
import { computeSaPromotionRelegation, startNextCareerSeason, applySaPromotionRelegation } from "./season-transition";
import { advanceTournaments } from "./tournament-progression";

function makeSaDb(compId: string, count: number): EditorDatabase {
  const db = createDefaultDatabase();
  const template = db.clubs[0];
  const comp = southAmerica2026Competitions.find((c) => c.id === compId)!;
  db.clubs = Array.from({ length: count }, (_, i) => ({
    ...template,
    id: `sa-${compId}-${i}`,
    name: `${comp.name} ${i + 1}`,
    shortName: `S${i + 1}`,
    country: comp.country,
    division: "Sem divisão nacional" as const,
    state: undefined,
    sourceCompetitionId: compId,
    sourceCompetitionTier: comp.tier,
  }));
  return db;
}

function playAll(db: EditorDatabase, season = createCareerSeason(db, db.clubs[0].id, 2026)!) {
  let cur = season;
  for (let guard = 0; guard < 20000; guard++) {
    const due = [...cur.fixtures].filter((f) => f.status === "scheduled").sort((a, b) => (a.scheduledDate ?? "").localeCompare(b.scheduledDate ?? "") || a.calendarRound - b.calendarRound)[0];
    if (!due) break;
    cur = completeCareerFixture(cur, due.id, { home: 1, away: 0, playerContributions: [] }, db);
  }
  return cur;
}

describe("season-transition", () => {
  it("computes SA promotion/relegation from completed league season", () => {
    // Build a small tier-1/tier-2 country setup
    const db = createDefaultDatabase();
    const template = db.clubs[0];
    const t1 = southAmerica2026Competitions.find((c) => c.id === "CLPD")!;
    const t2 = southAmerica2026Competitions.find((c) => c.id === "CL2B")!;
    db.clubs = [
      ...Array.from({ length: 8 }, (_, i) => ({ ...template, id: `t1-${i}`, name: `T1 ${i + 1}`, shortName: `T1${i + 1}`, country: "Chile", division: "Sem divisão nacional" as const, state: undefined, sourceCompetitionId: "CLPD", sourceCompetitionTier: t1.tier })),
      ...Array.from({ length: 8 }, (_, i) => ({ ...template, id: `t2-${i}`, name: `T2 ${i + 1}`, shortName: `T2${i + 1}`, country: "Chile", division: "Sem divisão nacional" as const, state: undefined, sourceCompetitionId: "CL2B", sourceCompetitionTier: t2.tier })),
    ];

    const season = playAll(db, createCareerSeason(db, db.clubs[0].id, 2026)!);
    const pr = computeSaPromotionRelegation(season, db);
    // CLPD has relegationSlots 2, CL2B has promotionSlots 2
    expect(pr.relegated.filter((r) => r.from === "CLPD").length).toBe(2);
    expect(pr.promoted.filter((r) => r.from === "CL2B").length).toBe(2);
    expect(pr.relegated.filter((r) => r.from === "CLPD").every((r) => r.to === "CL2B")).toBe(true);
    expect(pr.promoted.filter((r) => r.from === "CL2B").every((r) => r.to === "CLPD")).toBe(true);

    const nextDb = applySaPromotionRelegation(db, pr);
    const clpdDown = pr.relegated.filter((r) => r.from === "CLPD").map((r) => r.clubId);
    for (const id of clpdDown) expect(nextDb.clubs.find((c) => c.id === id)?.sourceCompetitionId).toBe("CL2B");
  });

  it("starts next SA career season with rollover", () => {
    const db = makeSaDb("CLPD", 8);
    const save = {
      id: "save-sa", name: "SA", managerName: "M", clubId: db.clubs[0].id, clubName: db.clubs[0].name,
      division: "Sem divisão nacional" as const, round: 1, budget: 1000, inGameDate: "2026-01-15", updatedAt: "2026-01-15T00:00:00Z",
      progress: { competitionSeason: createCareerSeason(db, db.clubs[0].id, 2026)!, page: "hub" as const },
    };
    let played = playAll(db, save.progress!.competitionSeason!);
    // Ensure no pending fixtures remain (including continental/knockout unlocked by progression)
    for (let guard = 0; guard < 50000; guard++) {
      const due = played.fixtures.filter((f) => f.status === "scheduled").sort((a, b) => (a.scheduledDate ?? "").localeCompare(b.scheduledDate ?? "") || a.calendarRound - b.calendarRound)[0];
      if (!due) break;
      played = completeCareerFixture(played, due.id, { home: 1, away: 0, playerContributions: [] }, db);
      for (let i = 0; i < 10; i++) { const n = advanceTournaments(played, db); if (n === played) break; played = n; }
    }
    // Keep test focused on domestic SA rollover; drop incomplete continental fixtures if any.
    played = { ...played, fixtures: played.fixtures.filter((f) => f.type !== "continental") };
    const pending = played.fixtures.filter((f) => f.status !== "played" && f.status !== "cancelled");
    if (pending.length) {
      played = { ...played, fixtures: played.fixtures.map((f) => (f.status === "played" || f.status === "cancelled") ? f : { ...f, status: "cancelled" as const }) };
    }
    save.progress!.competitionSeason = played;
    save.inGameDate = "2026-12-20";
    const result = startNextCareerSeason(save as CareerSave, db, { operationId: "roll-1", expectedRevision: 0, fromDate: "2026-12-20" });
    expect(result.nextSeason.season).toBe(2027);
    expect(result.save.progress?.competitionSeason?.season).toBe(2027);
    expect(nextCareerFixture(result.nextSeason)).not.toBeNull();
  });
});
