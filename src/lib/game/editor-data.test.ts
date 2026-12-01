import { describe, expect, it } from "vitest";
import { createDefaultDatabase, buildSquadFromDatabase, enforceEditorSquadLimit, MAX_CLUB_SQUAD_SIZE, upgradeEditorDatabase, type EditorDatabase } from "./editor-data";

describe("editor database", () => {
  it("creates complete squads for all default clubs", () => {
    const database = createDefaultDatabase();
    expect(database.clubs).toHaveLength(16);
    expect(new Set(database.clubs.map((club) => club.division))).toEqual(new Set(["Série A", "Série B", "Série C", "Série D"]));
    for (const club of database.clubs) {
      const players = database.players.filter((player) => player.clubId === club.id);
      expect(players.length).toBeGreaterThanOrEqual(18);
      expect(new Set(players.map((player) => player.shirtNumber)).size).toBe(players.length);
      expect(players.some((player) => player.marketStatus === "sale")).toBe(true);
      expect(players.some((player) => player.marketStatus === "loan")).toBe(true);
    }
  });

  it("seeds sale and loan listings while upgrading a legacy editor save", () => {
    const database = createDefaultDatabase();
    const legacy = {
      ...database,
      players: database.players.map((player) => Object.fromEntries(Object.entries(player).filter(([key]) => key !== "marketStatus"))),
    } as unknown as EditorDatabase;
    const upgraded = upgradeEditorDatabase(legacy);
    for (const club of upgraded.clubs) {
      const market = upgraded.players.filter((player) => player.clubId === club.id).map((player) => player.marketStatus);
      expect(market).toContain("sale");
      expect(market).toContain("loan");
    }
  });

  it("gives outfield players a second position", () => {
    const database = createDefaultDatabase();
    const outfield = database.players.filter((player) => player.primaryPosition !== "G");
    expect(outfield.every((player) => player.secondaryPosition)).toBe(true);
  });

  it("disambiguates same-named clubs from different countries", () => {
    const database = createDefaultDatabase();
    const [first, second] = database.clubs;
    second.name = first.name;
    second.country = "Equador";
    const upgraded = upgradeEditorDatabase(database);
    const names = upgraded.clubs.map((club) => club.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain(`${first.name} (Equador)`);
  });

  it("repairs short names that the database would reject", () => {
    const database = createDefaultDatabase();
    database.clubs[0].shortName = "T";
    const upgraded = upgradeEditorDatabase(database);
    const repaired = upgraded.clubs[0].shortName;
    expect(repaired.length).toBeGreaterThanOrEqual(2);
    expect(repaired.length).toBeLessThanOrEqual(8);
  });

  it("guards oversized catalogs without limiting complete real squads to 35", () => {
    const database = createDefaultDatabase();
    const clubId = database.clubs[0].id;
    const template = database.players.find((player) => player.clubId === clubId)!;
    const oversized = [...database.players, ...Array.from({ length: MAX_CLUB_SQUAD_SIZE + 10 }, (_, index) => ({ ...template, id: `extra-${index}`, shirtNumber: 50 + index }))];
    const limited = enforceEditorSquadLimit(oversized);
    expect(limited.filter((player) => player.clubId === clubId)).toHaveLength(MAX_CLUB_SQUAD_SIZE);
  });
});

it("preserves editor shirt numbers independently of internal player ids", () => {
  const database = createDefaultDatabase();
  const club = database.clubs[0];
  const player = database.players.find((p) => p.clubId === club.id)!;
  player.shirtNumber = 99;
  const converted = buildSquadFromDatabase(database, club.name)!.find((p) => p.sourceId === player.id)!;
  expect(converted.shirtNumber).toBe(99);
  expect(converted.id).not.toBe(99);
});
