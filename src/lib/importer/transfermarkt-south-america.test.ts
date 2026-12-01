import { expect, it, vi } from "vitest";
import { normalizeLiveClub, normalizeLivePlayer, collectNationalSnapshot, liveRequestSchema, type LiveCheckpoint, type LiveRequest } from "./transfermarkt-live";
import { applyTransfermarktSnapshot } from "./transfermarkt";
import { allCompetitionIds, allSourceCountryNames, brazil2026Competitions, importRegions, regionForCompetition, southAmerica2026Competitions } from "./transfermarkt-regions";

function roster(clubId: string, countryName: string) {
  return normalizeLiveClub(
    { id: clubId, name: `Club ${clubId}`, shortName: `C${clubId}`, colors: ["#112233", "#ffffff"], league: { countryName } },
    { id: clubId, players: Array.from({ length: 11 }, (_, i) => ({
      id: `${clubId}${i}`, name: `Player ${clubId}-${i}`, position: i ? "Central Midfield" : "Goalkeeper",
      dateOfBirth: "2000-01-01", age: null, shirtNumber: i + 1, foot: null, marketValue: null, contract: null,
    })) },
    clubId, "2026-11-30T12:00:00Z", { allowedCountries: allSourceCountryNames },
  );
}

function requestForRegion() {
  return vi.fn(async (body: LiveRequest): Promise<unknown> => {
    if (body.action === "seasons") return { id: body.competition, name: body.competition, seasons: [{ id: "2025", name: "2026" }] };
    if (body.action === "members") {
      const competition = southAmerica2026Competitions.find(item => item.id === body.competition) ?? brazil2026Competitions.find(item => item.id === body.competition)!;
      // Copas e ligas do mesmo país compartilham clubes: o primeiro participante
      // de cada competição é sempre o mesmo, para exercitar a deduplicação.
      return { id: body.competition, name: competition.name, seasonId: body.season, clubs: [
        { id: "900000", name: "Clube compartilhado" },
        ...Array.from({ length: competition.expected - 1 }, (_, i) => ({ id: String(Number(competition.id.charCodeAt(0)) * 100000 + Number(body.competition.length) * 1000 + i + 1), name: `Clube ${body.competition}-${i}` })),
      ] };
    }
    if (body.action === "club") {
      const competition = southAmerica2026Competitions.find(item => item.id === body.club.slice(0, 3)) ?? southAmerica2026Competitions[4];
      return roster(body.club, competition.sourceCountryNames[0]);
    }
    throw new Error(`Ação inesperada: ${body.action}`);
  });
}

it("descreve um manifesto sul-americano verificável, sem IDs repetidos", () => {
  const countries = new Set(southAmerica2026Competitions.map(competition => competition.country));
  expect(countries.size).toBe(9);
  expect(southAmerica2026Competitions.length).toBeGreaterThan(20);
  expect(new Set(southAmerica2026Competitions.map(competition => competition.id)).size).toBe(southAmerica2026Competitions.length);
  expect(allCompetitionIds).toContain("ARG1");
  expect(allCompetitionIds).toContain("BRA4");
  expect(regionForCompetition("ARG1")).toBe("south-america");
  expect(regionForCompetition("BRA1")).toBe("brazil");
  expect(importRegions["south-america"].strictMemberCounts).toBe(false);
});

it("mantém o proxy fechado: só competições do manifesto são aceitas", () => {
  expect(liveRequestSchema.safeParse({ action: "seasons", competition: "ARG1" }).success).toBe(true);
  expect(liveRequestSchema.safeParse({ action: "members", competition: "COL1", season: "2025" }).success).toBe(true);
  expect(liveRequestSchema.safeParse({ action: "seasons", competition: "CB20" }).success).toBe(false);
});

it("aceita clube argentino quando o país está no manifesto, mas não fora dele", () => {
  expect(roster("700", "Argentina")).toMatchObject({ id: "700" });
  expect(() => normalizeLiveClub(
    { id: "701", name: "Foreign", league: { countryName: "Japan" } },
    { id: "701", players: [] }, "701", "2026-11-30T12:00:00Z",
    { allowedCountries: allSourceCountryNames, allowIncompleteRosters: true },
  )).toThrow(/manifesto/);
});

it("omite jogadores sem posição/idade fora do Brasil em vez de descartar o clube inteiro", () => {
  const player = (id: string, position: string | null) => ({ id, name: `Player ${id}`, position, dateOfBirth: "2000-01-01", age: null, shirtNumber: null, foot: null, marketValue: null, contract: null });
  const players = [player("800", "Goalkeeper"), ...Array.from({ length: 10 }, (_, i) => player(`80${i + 1}`, "Central Midfield")), player("899", null)];
  const club = normalizeLiveClub(
    { id: "800", name: "Club 800", league: { countryName: "Argentina" } },
    { id: "800", players }, "800", "2026-11-30T12:00:00Z",
    { allowedCountries: allSourceCountryNames, allowUnknownPlayers: true, allowIncompleteRosters: true },
  );
  expect(club.players).toHaveLength(11);
  expect(club.players.some(item => item.id === "899")).toBe(false);
  // O Brasil continua exigindo elenco completo: um jogador sem posição barra o clube.
  expect(() => normalizeLiveClub(
    { id: "801", name: "Club 801", league: { countryName: "Brazil" } },
    { id: "801", players }, "801", "2026-11-30T12:00:00Z",
  )).toThrow(/idade\/nascimento ou posição/);
});

it("ignora clube sem elenco utilizável na fonte em vez de bloquear a coleta continental", async () => {
  const base = requestForRegion();
  const request = vi.fn(async (body: LiveRequest): Promise<unknown> => {
    if (body.action === "club" && body.club === "900000") return { ...roster("900000", "Argentina"), players: [] };
    return base(body);
  });
  const progress = vi.fn();
  let saved: LiveCheckpoint | null = null;
  const empty = await collectNationalSnapshot({ region: "south-america", request, progress, save: async value => { saved = value; } });
  expect(empty.clubs.some(club => club.id === "900000")).toBe(false);
  expect(saved!.skipped?.some(item => item.clubId === "900000")).toBe(true);
  expect(progress.mock.calls.some(([message]) => message.includes("ignorado"))).toBe(true);
  // Ao retomar o checkpoint salvo, o clube ignorado não é consultado outra vez.
  const resume = vi.fn(async (body: LiveRequest): Promise<unknown> => {
    if (body.action === "club" && body.club === "900000") throw new Error("não deveria consultar de novo");
    return base(body);
  });
  await collectNationalSnapshot({ region: "south-america", request: resume, load: async () => saved });
  expect(resume.mock.calls.some(([body]) => body.action === "club" && body.club === "900000")).toBe(false);
});

it("mantém um jogador transferido apenas no clube atual informado pela fonte", () => {
  const base = { version: 2 as const, seasonId: "2026", generatedAt: "2026-11-30T12:00:00Z" };
  const argentina = { ...roster("700", "Argentina"), competitionId: "ARG1", division: "Sem divisão nacional" as const, country: "Argentina", level: 14 };
  const uruguay = { ...roster("701", "Uruguay"), competitionId: "URU1", division: "Sem divisão nacional" as const, country: "Uruguai", level: 14 };
  const moved = argentina.players[0];
  uruguay.players = uruguay.players.map((player, index) => index === 0
    ? { ...player, id: moved.id, name: moved.name, currentClub: argentina.name }
    : player);
  const snapshot = { ...base, competitions: [
    { id: "ARG1", name: "A", division: "Sem divisão nacional" as const, seasonId: "2025", country: "Argentina", level: 14 },
    { id: "URU1", name: "U", division: "Sem divisão nacional" as const, seasonId: "2025", country: "Uruguai", level: 14 },
  ], clubs: [argentina, uruguay] };
  const imported = applyTransfermarktSnapshot({ clubs: [], players: [] }, snapshot, [], {}, { allowIncompleteRosters: true });
  expect(imported.players).toHaveLength(21);
  const uru = imported.clubs.find(club => club.transfermarkt?.id === "701")!;
  expect(imported.players.filter(player => player.clubId === uru.id)).toHaveLength(10);
  expect(imported.players.some(player => player.transfermarkt?.id === moved.id && player.clubId === uru.id)).toBe(false);
});

it("preserva o clube atual do jogador ao normalizar o elenco", () => {
  const player = normalizeLivePlayer({ id: "1", name: "Jogador", position: "Goalkeeper", dateOfBirth: "2000-01-01", currentClub: "Club 700" }, "Club 700", "2026-11-30T12:00:00Z");
  expect(player).toMatchObject({ currentClub: "Club 700" });
});

it("coleta cada clube uma única vez e aplica país/nível do manifesto sem divisão nacional", async () => {
  const request = requestForRegion();
  const snapshot = await collectNationalSnapshot({ region: "south-america", request });
  expect(snapshot.competitions).toHaveLength(southAmerica2026Competitions.length);
  expect(snapshot.competitions?.every(competition => competition.country && competition.level)).toBe(true);
  expect(new Set(snapshot.clubs.map(club => club.id)).size).toBe(snapshot.clubs.length);
  expect(snapshot.clubs.filter(club => club.id === "900000")).toHaveLength(1);
  expect(snapshot.clubs.every(club => club.country !== "Brasil" || ["BRA1", "BRA2", "BRA3", "BRA4"].includes(club.competitionId ?? ""))).toBe(true);
  const argentinian = snapshot.clubs.find(club => club.competitionId === "ARG1")!;
  expect(argentinian.country).toBe("Argentina");
  expect(snapshot.clubs.every(club => club.competitionId === "ARG1" ? club.division === "Sem divisão nacional" : true)).toBe(true);

  const imported = applyTransfermarktSnapshot({ clubs: [], players: [] }, snapshot, [], {});
  expect(imported.clubs).toHaveLength(snapshot.clubs.length);
  expect(imported.players).toHaveLength(snapshot.clubs.length * 11);
  const foreign = imported.clubs.find(club => club.transfermarkt?.id === argentinian.id)!;
  expect(foreign.country).toBe("Argentina");
  expect(foreign.division).toBe("Sem divisão nacional");
  expect(foreign.state).toBeUndefined();
  expect(foreign.level).toBe(southAmerica2026Competitions.find(competition => competition.id === "ARG1")!.level);
});

it("não reaproveita um checkpoint de outra região", async () => {
  const checkpoint: LiveCheckpoint = {
    collectionVersion: 3, region: "south-america",
    snapshot: { version: 2, seasonId: "2026", generatedAt: "2026-11-30T12:00:00Z", competitions: [{ id: "ARG1", name: "A", division: "Sem divisão nacional", seasonId: "2025", country: "Argentina", level: 14 }], clubs: [] },
    members: [{ id: "700", name: "River", competitionId: "ARG1" }],
  };
  const request = requestForRegion();
  await collectNationalSnapshot({ region: "brazil", request, load: async () => checkpoint });
  expect(request.mock.calls.some(([body]) => body.action === "seasons" && body.competition === "BRA1")).toBe(true);
});
