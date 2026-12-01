import { convertPlayerMarketValue } from "@/lib/game/market-currency";
import { cleanForeignClubName } from "@/lib/game/club-name";
import {
  CANONICAL_TM_CLUB_TARGETS,
  NEW_2026_SERIE_D_SPECS,
  normalizeBrazilianClubIdentity,
  reconcileEditorDatabase,
} from "@/lib/game/club-reconciliation";
import { historicalHonourSchema } from "@/lib/game/honours";
import { loanContractSchema } from "@/lib/game/loans";
import { z } from "zod";
import { trustedPlayerPhoto } from "@/lib/game/source-player-photo";
import type { EditorClub, EditorDatabase, EditorPlayer } from "@/lib/game/editor-data";
import { normalizeName } from "./matching";
import { estimatePlayerOverall } from "@/lib/game/player-overall";

const numericId = z.string().regex(/^[1-9]\d*$/);
const playerSchema = z.object({
  nationalities: z.array(z.string().trim().min(1).max(100)).max(5).optional(),
  nationality: z.union([z.string().trim().min(1).max(100), z.array(z.string().trim().min(1).max(100)).max(5)]).nullable().optional(),
  loan: loanContractSchema.nullable().optional(),
  positionEstimated: z.boolean().optional(),
  manualCorrection: z.object({ fields: z.array(z.string()), correctedAt: z.iso.datetime({ offset: true }) }).optional(),
  photoUrl: z.string().max(2048).optional(),
  id: numericId, name: z.string().trim().min(1).max(250), dateOfBirth: z.iso.date().nullable().optional(), currentClub: z.string().trim().min(1).max(250).optional(),
  age: z.number().int().min(14).max(65), position: z.enum(["G", "L", "Z", "M", "A"]),
  shirtNumber: z.number().int().min(1).max(999).nullable(),
  foot: z.enum(["E", "D", "A"]).nullable(),
  contractEndsOn: z.iso.date().nullable(),
  marketValueEur: z.number().int().min(0).max(10_000_000_000).nullable(),
});
const divisionSchema = z.enum(["Série A", "Série B", "Série C", "Série D", "Sem divisão nacional"]);
const clubSchema = z.object({
  honours: z.array(historicalHonourSchema).optional(),
  competitionId: z.string().optional(), division: divisionSchema.optional(),
  country: z.string().trim().min(1).max(100).optional(), level: z.number().int().min(1).max(20).optional(),
  state: z.string().min(1).max(100).optional(), shortName: z.string().optional(), colors: z.array(z.string().regex(/^#[a-f\d]{6}$/i)).optional(),
  source: z.string().min(1), id: numericId, name: z.string().trim().min(1).max(250),
  fetchedAt: z.iso.datetime({ offset: true }), updatedAt: z.string().nullable(),
  stadiumName: z.string().trim().min(1).max(250).nullable(),
  stadiumCapacity: z.number().int().min(0).max(500_000).nullable(),
  coachName: z.string().trim().min(1).max(250).nullable(),
  players: z.array(playerSchema).max(200),
});
export const transfermarktSnapshotSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  competitions: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9]+$/), name: z.string().min(1), division: divisionSchema, seasonId: z.string().min(1), country: z.string().trim().min(1).max(100).optional(), level: z.number().int().min(1).max(20).optional(), type: z.enum(["league", "cup"]).optional(), tier: z.number().int().min(0).max(10).optional() })).optional(),
  generatedAt: z.iso.datetime({ offset: true }).nullable(),
  seasonId: z.string().regex(/^\d{4}$/).nullable(), clubs: z.array(clubSchema).max(2000),
});
export type TransfermarktSnapshot = z.infer<typeof transfermarktSnapshotSchema>;
type CatalogClub = { source: string; name: string; state: string };
type Link = { transfermarktId: string | null; approved: boolean };

/** Pure allowlisted overlay. Caller must never apply this to an active career snapshot.
 * Version 2 imports competition members; new ratings and finances are simulation estimates.
 */
export function applyTransfermarktSnapshot(
  database: EditorDatabase, input: unknown, catalog: CatalogClub[], links: Record<string, Link>,
  options: { allowIncompleteRosters?: boolean } = {},
): EditorDatabase {
  const snapshot = transfermarktSnapshotSchema.parse(input);
  if (!snapshot.clubs.length) return database;
  if (!snapshot.generatedAt) throw new Error("Missing snapshot collection date");
  // A fonte repete no elenco de 2025 jogadores que se transferiram no meio da temporada.
  // Cada jogador fica só no clube atual informado pela fonte; sem essa indicação, no primeiro.
  const currentClubByPlayer = new Map<string, string>();
  const occurrences = new Map<string, { source: string; name: string; shortName?: string }[]>();
  for (const incoming of snapshot.clubs) for (const player of incoming.players) {
    if (player.currentClub) currentClubByPlayer.set(player.id, player.currentClub);
    occurrences.set(player.id, [...(occurrences.get(player.id) ?? []), { source: incoming.source, name: incoming.name, shortName: incoming.shortName }]);
  }
  const ownerByPlayer = new Map<string, string>();
  for (const [playerId, clubs] of occurrences) {
    if (clubs.length === 1) { ownerByPlayer.set(playerId, clubs[0].source); continue; }
    const current = currentClubByPlayer.get(playerId);
    const preferred = current
      ? clubs.find(club => normalizeName(club.name) === normalizeName(current) || (club.shortName !== undefined && normalizeName(club.shortName) === normalizeName(current)))
      : undefined;
    ownerByPlayer.set(playerId, (preferred ?? clubs[0]).source);
  }
  for (const incoming of snapshot.clubs) {
    const seen = new Set<string>();
    incoming.players = incoming.players.filter(player => {
      if (ownerByPlayer.get(player.id) !== incoming.source || seen.has(player.id)) return false;
      seen.add(player.id);
      return true;
    });
  }
  const updates = new Map<string, z.infer<typeof clubSchema>>();
  const clubIds = new Set<string>(), playerIds = new Set<string>();
  for (const incoming of snapshot.clubs) {
    const registered = catalog.find((club) => club.source === incoming.source);
    const link = links[incoming.source];
    const competition = snapshot.competitions?.find(item => item.id === incoming.competitionId);
    const incomingCountry = incoming.country ?? "Brasil";
    const fromCompetition = snapshot.version === 2 && competition && competition.division === incoming.division && (competition.country ?? "Brasil") === incomingCountry;
    if (snapshot.version === 2 ? !fromCompetition : (!registered || !link?.approved || link.transfermarktId !== incoming.id)) {
      throw new Error(`Unapproved Transfermarkt link: ${incoming.source}`);
    }
    if (clubIds.has(incoming.id) || updates.has(incoming.source)) throw new Error("Duplicate club identity");
    clubIds.add(incoming.id);
    if (!options.allowIncompleteRosters && incoming.players.length < 11) throw new Error("Roster has fewer than 11 players");
    if (!options.allowIncompleteRosters && !incoming.players.some((player) => player.position === "G")) throw new Error("Roster has no goalkeeper");
    for (const player of incoming.players) {
      if (playerIds.has(player.id)) throw new Error("Duplicate Transfermarkt player identity");
      playerIds.add(player.id);
    }
    updates.set(incoming.source, incoming);
  }
  const workingDatabase = reconcileEditorDatabase(database).database;
  // A source ID is a reliable identity even if an old catalog already contains
  // duplicate rows or the player moved between clubs. Names alone are not.
  const playersByExternalId = new Map<string, EditorPlayer[]>();
  for (const old of workingDatabase.players) {
    const id = old.transfermarkt?.id;
    if (id) playersByExternalId.set(id, [...(playersByExternalId.get(id) ?? []), old]);
  }
  const playersByClub = new Map<string, EditorPlayer[]>();
  const targets = new Map<string, z.infer<typeof clubSchema>>();
  const baseClubs = [...workingDatabase.clubs];
  const normalizedClub = (name: string) => normalizeBrazilianClubIdentity(name);
  for (const incoming of updates.values()) {
    const incomingCountry = incoming.country ?? "Brasil";
    const incomingName = incomingCountry === "Brasil" ? incoming.name : cleanForeignClubName(incoming.name);
    const registered = catalog.find(entry => entry.source === incoming.source || links[entry.source]?.approved && links[entry.source]?.transfermarktId === incoming.id);
    const linked = baseClubs.filter(club => club.transfermarkt?.id === incoming.id);
    const explicitTarget = CANONICAL_TM_CLUB_TARGETS[incoming.id];
    const sameCountry = (club: EditorClub) => club.country.trim().toLowerCase() === incomingCountry.trim().toLowerCase();
    const registeredMatches = registered
      ? baseClubs.filter(club => !club.transfermarkt && sameCountry(club) && club.name === registered.name && (!registered.state || !club.state || club.state === registered.state))
      : [];
    const explicitMatches = explicitTarget
      ? baseClubs.filter(club => !club.transfermarkt && sameCountry(club) && club.name === explicitTarget[0] && (!club.state || club.state === explicitTarget[1]))
      : [];
    const candidates = baseClubs.filter(club => !club.transfermarkt && sameCountry(club) && (!incoming.state || !club.state || incoming.state === club.state));
    // Prefer an exact source short name (Botafogo-PB) to a generic official name (Botafogo FC).
    const shortMatches = incoming.shortName ? candidates.filter(club => normalizedClub(club.name) === normalizedClub(incoming.shortName!)) : [];
    let matches = linked.length
      ? linked
      : registeredMatches.length
        ? registeredMatches
        : explicitMatches.length
          ? explicitMatches
          : shortMatches.length
            ? shortMatches
            : candidates.filter(club => normalizedClub(club.name) === normalizedClub(incomingName));
    if (matches.length > 1) {
      const exact = (name: string) => normalizeName(name).replace(/ (fc|futebol clube)$/, "");
      const narrowed = matches.filter(club => exact(club.name) === exact(incoming.shortName ?? incomingName));
      if (narrowed.length === 1) matches = narrowed;
    }
    if (matches.length > 1) throw new Error(`Clube ambíguo: ${incoming.name}. Confira o vínculo antes de importar.`);
    let club = matches[0];
    if (!club && snapshot.version === 2) {
      const spec = incomingCountry === "Brasil" ? NEW_2026_SERIE_D_SPECS[incoming.id] : undefined;
      // O banco exige short_name entre 2 e 8 caracteres; clubes de uma palavra geram só a inicial.
      const foreignInitials = (incoming.shortName ?? incoming.name).split(/\s+/).filter(word => /^\p{L}/u.test(word)).map(word => word[0]).join("").slice(0, 3).toUpperCase();
      const foreignShortName = foreignInitials.length >= 2
        ? foreignInitials
        : (normalizeName(incoming.name).replace(/[^a-z0-9]/g, "").slice(0, 3).toUpperCase() || "TM").padEnd(2, "M");
      const incomingCompetition = snapshot.competitions?.find(item => item.id === incoming.competitionId);
      club = {
        id: crypto.randomUUID(),
        name: spec?.name ?? (incomingCountry === "Brasil" ? incoming.name : incomingName),
        shortName: spec?.shortName ?? (incomingCountry === "Brasil"
          ? (incoming.shortName ?? incoming.name).slice(0, 3).toUpperCase()
          : foreignShortName),
        division: incoming.division!,
        ...(incoming.competitionId ? { sourceCompetitionId: incoming.competitionId } : {}),
        ...(incomingCompetition?.tier !== undefined ? { sourceCompetitionTier: incomingCompetition.tier } : {}),
        state: incomingCountry === "Brasil" ? incoming.state ?? spec?.state : undefined,
        country: incomingCountry,
        foundedYear: 0,
        primaryColor: incoming.colors?.[0] ?? spec?.primaryColor ?? "#246e43",
        secondaryColor: incoming.colors?.[1] ?? spec?.secondaryColor ?? "#ffffff",
        stadiumName: incoming.stadiumName ?? "Não informado",
        stadiumCapacity: incoming.stadiumCapacity ?? 0,
        coachName: incoming.coachName ?? "Não informado",
        level: incoming.level ?? ({ "Série A": 16, "Série B": 12, "Série C": 8, "Série D": 5 } as const)[incoming.division as "Série A" | "Série B" | "Série C" | "Série D"] ?? 5,
        kitStyle: "lisa",
      } satisfies EditorClub;
      baseClubs.push(club);
    }
    if (club) {
      if (targets.has(club.id)) throw new Error("Two Transfermarkt clubs matched the same local club");
      targets.set(club.id, incoming);
    }
  }
  const clubs = baseClubs.map((club) => {
    const incoming = targets.get(club.id);
    if (!incoming) return club;
    const previous = workingDatabase.players.filter((player) => player.clubId === club.id);
    const senior = [...incoming.players].sort((a, b) => Number(b.position === "G") - Number(a.position === "G"));
    const reused = new Set<string>();
    const resolveClub = (externalId?: string) => [...targets].find(([, incoming]) => incoming.id === externalId)?.[0] ?? baseClubs.find(item => item.transfermarkt?.id === externalId)?.id;
    const roster = senior.map((player, index): EditorPlayer => {
      // Name matching is only used for game defaults, never for approving a club/link.
      const linked = playersByExternalId.get(player.id) ?? [];
      // Prefer the current club's row; otherwise retain the first linked ID.
      const matches = linked.length ? [linked.find(old => old.clubId === club.id) ?? linked[0]]
        : previous.filter((old) => !old.transfermarkt && normalizeName(old.name) === normalizeName(player.name));
      const old = matches.length === 1 && !reused.has(matches[0].id) ? matches[0] : undefined;
      if (old) reused.add(old.id);
      // Existing catalog ratings may be user edits; only estimate new players on import.
      const overall = old?.overall ?? estimatePlayerOverall({ age: player.age, starRating: 2, transfermarkt: { id: player.id, collectedAt: incoming.fetchedAt, season: snapshot.seasonId ?? "2026", marketValueEur: player.marketValueEur } }, { ...club, division: incoming.division ?? club.division });
      return convertPlayerMarketValue({
        id: old?.id ?? crypto.randomUUID(), clubId: club.id, name: player.name,
        ...(player.loan ? { loan: { ...player.loan, owner: { ...player.loan.owner, clubId: resolveClub(player.loan.owner.externalId) }, borrower: { ...player.loan.borrower, clubId: resolveClub(player.loan.borrower.externalId) } } } : {}),
        transfermarkt: { id: player.id, collectedAt: incoming.fetchedAt, season: snapshot.seasonId ?? "2026",
          manualCorrection: player.manualCorrection, photoUrl: trustedPlayerPhoto(player.photoUrl) ?? (old?.transfermarkt?.id === player.id ? trustedPlayerPhoto(old.transfermarkt.photoUrl) : undefined), marketValueEur: player.marketValueEur, dateOfBirth: player.dateOfBirth ?? null, modelVersion: old ? old.transfermarkt?.modelVersion : "market-context-v2",
          estimatedFields: ["overall", "salaryMonthlyBrl", "marketValueBrl", ...(player.positionEstimated ? ["primaryPosition"] : []), ...(!player.foot ? ["preferredFoot"] : []), ...(!player.contractEndsOn ? ["contractEndsOn"] : []), ...(!player.shirtNumber ? ["shirtNumber"] : [])] },
        shirtNumber: player.shirtNumber ?? old?.shirtNumber ?? index + 1,
        nationalities: player.nationalities ?? (player.nationality ? (Array.isArray(player.nationality) ? player.nationality : [player.nationality]) : old?.nationalities ?? []),
        age: player.age, primaryPosition: player.position, secondaryPosition: null,
        preferredFoot: player.foot ?? old?.preferredFoot ?? "D", overall,
        starRating: old?.starRating ?? Math.max(1, Math.min(5, Math.round((overall - 30) / 12))),
        qualityPrimary: old?.qualityPrimary ?? ({ G: "Colocação", L: "Cruzamento", Z: "Desarme", M: "Armação", A: "Finalização" } as const)[player.position], qualitySecondary: old?.qualitySecondary ?? "Simulação",
        energy: 100, salaryMonthlyBrl: old?.salaryMonthlyBrl ?? Math.round(overall * overall * 8),
        // Values without a known EUR source retain their existing simulated BRL amount.
        marketValueBrl: old?.marketValueBrl ?? Math.round(overall ** 3 * 5),
        goals: 0, assists: 0, ownGoals: 0, averageRating: null,
        contractEndsOn: player.contractEndsOn ?? old?.contractEndsOn ?? "2027-12-31", marketStatus: "normal",
      });
    });
    playersByClub.set(club.id, roster);
    const incomingCompetition = snapshot.competitions?.find(item => item.id === incoming.competitionId);
    return { ...club, honours: incoming.honours ?? club.honours, state: club.state ?? incoming.state,
      sourceCompetitionId: incoming.competitionId ?? club.sourceCompetitionId,
      sourceCompetitionTier: incomingCompetition?.tier ?? club.sourceCompetitionTier,
      transfermarkt: { id: incoming.id, collectedAt: incoming.fetchedAt, season: snapshot.seasonId ?? "2026", honours: incoming.honours ?? club.honours, sourceCompetitionId: incoming.competitionId ?? club.transfermarkt?.sourceCompetitionId },
      division: snapshot.version === 2 ? incoming.division! : club.division, stadiumName: incoming.stadiumName ?? club.stadiumName,
      stadiumCapacity: incoming.stadiumCapacity ?? club.stadiumCapacity,
      coachName: incoming.coachName ?? club.coachName };
  });
  const importedPlayers = Array.from(playersByClub.values()).flat();
  const importedIds = new Set(importedPlayers.map(player => player.id));
  const importedExternalIds = new Set(importedPlayers.map(player => player.transfermarkt!.id));
  return { clubs, players: [...workingDatabase.players.filter((player) => !playersByClub.has(player.clubId) && !importedIds.has(player.id)
    && (!player.transfermarkt || !importedExternalIds.has(player.transfermarkt.id))), ...importedPlayers] };
}

/** Bundled, validated snapshot only; never scrape from a browser or during a match. */
export async function applyBundledTransfermarkt(database: EditorDatabase) {
  const [{ default: snapshot }, { default: catalog }, { default: links }] = await Promise.all([
    import("@/data/transfermarkt-snapshot.json"), import("@/data/brazil-clubs.json"),
    import("../../../scripts/transfermarkt/clubs.json"),
  ]);
  return applyTransfermarktSnapshot(database, snapshot, catalog, links);
}
