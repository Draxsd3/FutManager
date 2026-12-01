import { CANONICAL_TM_CLUB_TARGETS, NEW_2026_SERIE_D_SPECS } from "@/lib/game/club-reconciliation";
import { historicalHonourSchema } from "@/lib/game/honours";
import { manualCorrectionSchema } from "./transfermarkt-corrections";
import { loanContractSchema } from "@/lib/game/loans";
import { z } from "zod";
import { trustedPlayerPhoto } from "@/lib/game/source-player-photo";
import { transfermarktSnapshotSchema, type TransfermarktSnapshot } from "./transfermarkt";
import { allCompetitionIds, importRegions, type ImportRegionId } from "./transfermarkt-regions";

export const COLLECTION_VERSION = 3;
/** Compatibilidade com consumidores e testes que ainda usam a lista brasileira. */
export const nationalCompetitions = importRegions.brazil.competitions.map(({ id, division, expected, country, level, type, tier }) => ({ id, division, expected, country, level, type, tier }));
export const liveRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("honours"), club: z.string().regex(/^[1-9]\d{0,9}$/) }),
  z.object({ action: z.literal("loans"), player: z.string().regex(/^[1-9]\d{0,9}$/) }),
  z.object({ action: z.literal("seasons"), competition: z.enum(allCompetitionIds) }),
  z.object({ action: z.literal("members"), competition: z.enum(allCompetitionIds), season: z.string().regex(/^\d{4}$/) }),
  z.object({ action: z.literal("club"), club: z.string().regex(/^[1-9]\d{0,9}$/), season: z.string().regex(/^\d{4}$/), corrections: z.array(manualCorrectionSchema).max(200).optional() }),
]);
export type LiveRequest = z.infer<typeof liveRequestSchema>;
const memberSchema = z.object({ id: z.string().regex(/^[1-9]\d*$/), name: z.string().min(1) });
export const membersSchema = z.object({ id: z.string(), name: z.string(), seasonId: z.string(), clubs: z.array(memberSchema).max(200) });
const seasonsSchema = z.object({ id: z.string(), name: z.string(), seasons: z.array(z.object({ id: z.string().regex(/^\d{4}$/), name: z.string() })) });
export function resolveSeason(input: unknown, competition: string, year = "2026") {
  const parsed = seasonsSchema.parse(input);
  if (parsed.id !== competition) throw new Error("A fonte retornou outra competição.");
  const matches = parsed.seasons.filter(season => season.name.trim() === year);
  if (matches.length !== 1) throw new Error(`${competition}: temporada ${year} ausente ou ambígua na fonte.`);
  return { id: parsed.id, name: parsed.name, seasonId: matches[0].id };
}

const positions: Record<string, "G" | "L" | "Z" | "M" | "A"> = {
  Goalkeeper: "G", "Centre-Back": "Z", Sweeper: "Z", "Left-Back": "L", "Right-Back": "L", "Left Wing-Back": "L", "Right Wing-Back": "L",
  "Defensive Midfield": "M", "Central Midfield": "M", "Attacking Midfield": "M", "Left Midfield": "M", "Right Midfield": "M",
  "Left Winger": "A", "Right Winger": "A", "Second Striker": "A", "Centre-Forward": "A",
};
const rawPlayerSchema = z.object({
  nationalities: z.array(z.string().trim().min(1)).max(5).optional(),
  citizenship: z.array(z.string().trim().min(1)).max(5).nullable().optional(),
  nationality: z.union([z.string(), z.array(z.string())]).nullable().optional(),
  manualCorrection: z.object({ fields: z.array(z.string()), correctedAt: z.iso.datetime({ offset: true }) }).optional(),
  id: z.string(), name: z.string(), position: z.string().nullable(), currentClub: z.string().trim().min(1).max(250).nullable().optional(),
  imageUrl: z.unknown().optional(),
  age: z.number().int().nullable().optional(), dateOfBirth: z.iso.date().nullable().optional(),
  shirtNumber: z.number().int().nullable().optional(), foot: z.string().nullable().optional(),
  contract: z.iso.date().nullable().optional(), marketValue: z.number().int().nullable().optional(),
});
const profileSchema = z.object({
  id: z.string(), name: z.string(), addressLine1: z.string().nullable().optional(), addressLine2: z.string().nullable().optional(), addressLine3: z.string().nullable().optional(), shortName: z.string().nullable().optional(), colors: z.array(z.string()).optional(),
  league: z.object({ countryName: z.string().nullable().optional() }).nullable().optional(),
  stadiumName: z.string().nullable().optional(), stadiumSeats: z.number().nullable().optional(),
  stadium: z.object({ addressLine1: z.string().nullable().optional(), addressLine2: z.string().nullable().optional(), countryName: z.string().nullable().optional(), name: z.string().nullable().optional(), capacity: z.number().nullable().optional() }).nullable().optional(),
  coach: z.object({ name: z.string().nullable().optional() }).nullable().optional(),
});

function stateFromPostalCode(address: string): string | undefined {
  const match = address.match(/\b(\d{5})(?:-\d{3})?\b/);
  if (!match) return undefined;
  const code = Number(match[1]);
  if (code >= 1000 && code <= 19999) return "São Paulo";
  if (code >= 20000 && code <= 28999) return "Rio de Janeiro";
  if (code >= 29000 && code <= 29999) return "Espírito Santo";
  if (code >= 30000 && code <= 39999) return "Minas Gerais";
  if (code >= 40000 && code <= 48999) return "Bahia";
  if (code >= 49000 && code <= 49999) return "Sergipe";
  if (code >= 50000 && code <= 56999) return "Pernambuco";
  if (code >= 57000 && code <= 57999) return "Alagoas";
  if (code >= 58000 && code <= 58999) return "Paraíba";
  if (code >= 59000 && code <= 59999) return "Rio Grande do Norte";
  if (code >= 60000 && code <= 63999) return "Ceará";
  if (code >= 64000 && code <= 64999) return "Piauí";
  if (code >= 65000 && code <= 65999) return "Maranhão";
  if (code >= 66000 && code <= 68899) return "Pará";
  if (code >= 68900 && code <= 68999) return "Amapá";
  if ((code >= 69000 && code <= 69299) || (code >= 69400 && code <= 69899)) return "Amazonas";
  if (code >= 69300 && code <= 69399) return "Roraima";
  if (code >= 69900 && code <= 69999) return "Acre";
  if ((code >= 70000 && code <= 72799) || (code >= 73000 && code <= 73699)) return "Distrito Federal";
  if ((code >= 72800 && code <= 72999) || (code >= 73700 && code <= 76799)) return "Goiás";
  if (code >= 76800 && code <= 76999) return "Rondônia";
  if (code >= 77000 && code <= 77999) return "Tocantins";
  if (code >= 78000 && code <= 78899) return "Mato Grosso";
  if (code >= 79000 && code <= 79999) return "Mato Grosso do Sul";
  if (code >= 80000 && code <= 87999) return "Paraná";
  if (code >= 88000 && code <= 89999) return "Santa Catarina";
  if (code >= 90000 && code <= 99999) return "Rio Grande do Sul";
  return undefined;
}
export function normalizeLivePlayer(input: unknown, clubName: string, collectedAt: string) {
  const player = rawPlayerSchema.parse(input);
  const reference = new Date(collectedAt);
  const born = player.dateOfBirth ? new Date(`${player.dateOfBirth}T00:00:00Z`) : null;
  const age = player.age ?? (born ? reference.getUTCFullYear() - born.getUTCFullYear() - Number(reference.toISOString().slice(5, 10) < player.dateOfBirth!.slice(5)) : null);
  const position = player.position ? positions[player.position] : undefined;
  if (age === null || !position) throw new Error(`${clubName} / ${player.name}: idade/nascimento ou posição não informados. Nada foi aplicado.`);
  return { nationalities: player.nationalities ?? player.citizenship ?? (player.nationality ? (Array.isArray(player.nationality) ? player.nationality : [player.nationality]) : undefined), manualCorrection: player.manualCorrection, id: player.id, name: player.name, age, position, photoUrl: trustedPlayerPhoto(player.imageUrl), dateOfBirth: player.dateOfBirth ?? null, currentClub: player.currentClub ?? undefined,
    shirtNumber: player.shirtNumber && player.shirtNumber > 0 ? player.shirtNumber : null,
    foot: ({ left: "E", right: "D", both: "A" } as const)[player.foot as "left" | "right" | "both"] ?? null,
    contractEndsOn: player.contract ?? null, marketValueEur: player.marketValue ?? null };
}

export function normalizeLiveClub(profileInput: unknown, squadInput: unknown, clubId: string, collectedAt = new Date().toISOString(), options: { allowIncompleteRosters?: boolean; allowedCountries?: readonly string[]; allowUnknownPlayers?: boolean } = {}) {
  const profile = profileSchema.parse(profileInput);
  const squad = z.object({ id: z.string(), updatedAt: z.string().nullable().optional(), players: z.array(rawPlayerSchema).max(200) }).parse(squadInput);
  if (profile.id !== clubId || squad.id !== clubId) throw new Error("A fonte retornou outro clube.");
  const allowed = options.allowedCountries ?? ["Brazil", "Brasil"];
  const observed = [profile.league?.countryName, profile.stadium?.countryName, profile.addressLine3].filter((country): country is string => typeof country === "string" && country.trim().length > 0);
  if (!observed.some(country => allowed.some(expected => country.trim().localeCompare(expected, undefined, { sensitivity: "base" }) === 0))) throw new Error(options.allowedCountries ? `${profile.name}: país da fonte não está no manifesto da coleta.` : `${profile.name}: país brasileiro não confirmado.`);
  // Fora do Brasil a fonte frequentemente omite posição/idade de jogadores jovens ou recém-chegados.
  // Em vez de descartar o clube inteiro, esses jogadores são omitidos do elenco (não são utilizáveis no jogo).
  const players = squad.players.flatMap(player => {
    try {
      return [normalizeLivePlayer(player, profile.name, collectedAt)];
    } catch (error) {
      if (options.allowUnknownPlayers && error instanceof Error && error.message.includes("idade/nascimento ou posição")) return [];
      throw error;
    }
  });
  if (!options.allowIncompleteRosters && players.length < 11) throw new Error("Elenco com menos de 11 jogadores.");
  const states: Record<string, string> = { AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins" };
  // Only match explicit "-UF" or "(UF)" tags; bare trailing words like "Ceará SC" mean Sporting Club, not Santa Catarina.
  const suffix = `${profile.shortName ?? ""}`.trim().match(/(?:-\s*|\()([A-Z]{2})\)?$/)?.[1]
    ?? profile.name.trim().match(/(?:-\s*|\()([A-Z]{2})\)?$/)?.[1];
  const address = [profile.addressLine1, profile.addressLine2, profile.stadium?.addressLine1, profile.stadium?.addressLine2].filter(Boolean).join(", ");
  const addressStates = [...new Set(Object.values(states).filter(state => address.split(/[,-]/).some(part => part.trim() === state)))];
  const addressTag = address.match(/(?:-\s*|\()([A-Z]{2})(?:\)|\b)/)?.[1];
  const state = suffix && states[suffix]
    ? states[suffix]
    : addressStates.length === 1
      ? addressStates[0]
      : addressTag && states[addressTag]
        ? states[addressTag]
        : stateFromPostalCode(address) ?? CANONICAL_TM_CLUB_TARGETS[clubId]?.[1] ?? NEW_2026_SERIE_D_SPECS[clubId]?.state;
  const club = { state, source: `transfermarkt:${clubId}`, id: clubId, name: profile.name,
    shortName: profile.shortName ?? undefined, colors: profile.colors?.filter(color => /^#[\da-f]{6}$/i.test(color)),
    fetchedAt: collectedAt, updatedAt: squad.updatedAt ?? null,
    stadiumName: profile.stadium?.name?.trim() || profile.stadiumName?.trim() || null,
    stadiumCapacity: profile.stadium?.capacity ?? profile.stadiumSeats ?? null, coachName: profile.coach?.name?.trim() || null, players };
  return transfermarktSnapshotSchema.shape.clubs.element.parse(club);
}

export type ImportProgress = (message: string) => void;
export type LiveCollectionIssue = { clubId: string; clubName: string; message: string };
export type LiveCheckpoint = { stagedAt?: string; collectionVersion?: number; region?: ImportRegionId; loanChecks?: string[]; snapshot: TransfermarktSnapshot; members: { id: string; name: string; competitionId: string; expectedPlayerIds?: string[] }[]; issues?: LiveCollectionIssue[]; skipped?: { clubId: string; clubName: string; reason: string }[]; seedId?: string };
export type LiveOptions = {
  region?: ImportRegionId;
  enrichLoans?: boolean;
  enrichHonours?: boolean;
  request: (body: LiveRequest, signal?: AbortSignal) => Promise<unknown>;
  progress?: ImportProgress; signal?: AbortSignal;
  load?: () => Promise<LiveCheckpoint | null>;
  seed?: () => Promise<LiveCheckpoint>; save?: (checkpoint: LiveCheckpoint | null) => Promise<void>;
  pause?: () => Promise<void>;
};
/** Short, sequential requests. A failed club never publishes a partial catalog. */
export async function collectNationalSnapshot(options: LiveOptions) {
  const region = options.region ?? "brazil";
  const manifest = importRegions[region];
  const manifestTotal = manifest.competitions.reduce((sum, competition) => sum + competition.expected, 0);
  const progress = options.progress ?? (() => undefined);
  const request = async (body: LiveRequest) => {
    options.signal?.throwIfAborted();
    await options.pause?.();
    options.signal?.throwIfAborted();
    return options.request(body, options.signal);
  };
  let checkpoint = await options.load?.() ?? null;
  const countLabel = () => manifest.strictMemberCounts ? `${checkpoint?.snapshot.clubs.length ?? 0}/${manifestTotal}` : `${checkpoint?.snapshot.clubs.length ?? 0}`;
  // Checkpoints are per-account, per-region and only reusable for a day, with a complete, validated manifest.
  if (checkpoint) {
    try {
      checkpoint.snapshot = transfermarktSnapshotSchema.parse(checkpoint.snapshot);
      const uniqueMembers = new Set(checkpoint.members.map(member => member.id));
      const knownCompetitions = checkpoint.members.every(member => manifest.competitions.some(competition => competition.id === member.competitionId));
      const completeManifest = manifest.competitions.every(competition => checkpoint!.snapshot.competitions?.some(item => item.id === competition.id && item.division === competition.division && (item.country ?? "Brasil") === competition.country));
      const exactCounts = !manifest.strictMemberCounts || manifest.competitions.every(competition => checkpoint!.members.filter(member => member.competitionId === competition.id).length === competition.expected && checkpoint!.snapshot.competitions?.filter(item => item.id === competition.id && item.division === competition.division).length === 1);
      const exactTotal = !manifest.strictMemberCounts || checkpoint.members.length === 156;
      if ((checkpoint.region ?? "brazil") !== region || checkpoint.snapshot.version !== 2 || checkpoint.snapshot.seasonId !== "2026" ||
        !checkpoint.snapshot.generatedAt || (!Number.isFinite(Date.parse(checkpoint.stagedAt ?? checkpoint.snapshot.generatedAt)) || Date.now() - Date.parse(checkpoint.stagedAt ?? checkpoint.snapshot.generatedAt) > 86_400_000) ||
        !checkpoint.members.length || uniqueMembers.size !== checkpoint.members.length || !knownCompetitions || !completeManifest || !exactCounts || !exactTotal ||
        new Set(checkpoint.snapshot.clubs.map(club => club.id)).size !== checkpoint.snapshot.clubs.length ||
        checkpoint.snapshot.clubs.some(club => !checkpoint!.members.some(member => member.id === club.id && member.competitionId === club.competitionId))) checkpoint = null;
    } catch { checkpoint = null; }
  }
  if (options.seed && region === "brazil") {
    options.signal?.throwIfAborted();
    const seed = await options.seed();
    if (!checkpoint) checkpoint = seed;
    else if (checkpoint.seedId !== seed.seedId) {
      if (!checkpoint.members.every(member => seed.members.some(other => other.id === member.id && other.competitionId === member.competitionId)) ||
          !checkpoint.snapshot.competitions?.every(comp => seed.snapshot.competitions?.some(other => other.id === comp.id && other.seasonId === comp.seasonId))) {
        throw new Error("O arquivo e a coleta salva têm participantes/temporadas diferentes. Nada foi alterado.");
      }
      const verifiedLoans = new Map(checkpoint.snapshot.clubs.flatMap(club => club.players).filter(player => checkpoint!.loanChecks?.includes(player.id) && player.loan !== undefined).map(player => [player.id, player.loan]));
      const revised = new Set(seed.snapshot.clubs.filter(club => club.players.some(player => player.manualCorrection)).map(club => club.id));
      checkpoint.snapshot.clubs = checkpoint.snapshot.clubs.filter(club => !revised.has(club.id) && !club.players.some(player => player.manualCorrection));
      const completed = new Set(checkpoint.snapshot.clubs.map(club => club.id));
      checkpoint.snapshot.clubs.push(...seed.snapshot.clubs.filter(club => !completed.has(club.id)));
      checkpoint.seedId = seed.seedId;
      for (const club of checkpoint.snapshot.clubs) for (const player of club.players) if (verifiedLoans.has(player.id)) player.loan = verifiedLoans.get(player.id);
      checkpoint.loanChecks = [...verifiedLoans.keys()];
    }
    await options.save?.(checkpoint);
    progress(`Arquivo brasileiro 2026 aproveitado: ${countLabel()} clubes válidos; consultando somente os pendentes…`);
  }
  if (!checkpoint) {
    checkpoint = { collectionVersion: COLLECTION_VERSION, region, snapshot: { version: 2, seasonId: "2026", generatedAt: new Date().toISOString(), competitions: [], clubs: [] }, members: [] };
    const seen = new Set<string>();
    for (const competition of manifest.competitions) {
      progress(`Verificando ${competition.name} — temporada 2026…`);
      const season = resolveSeason(await request({ action: "seasons", competition: competition.id }), competition.id);
      const members = membersSchema.parse(await request({ action: "members", competition: competition.id, season: season.seasonId }));
      const uniqueMembers = new Set(members.clubs.map(club => club.id));
      if (members.id !== competition.id || members.seasonId !== season.seasonId || uniqueMembers.size !== members.clubs.length) {
        throw new Error(`${competition.name}: lista de participantes inválida. Nada foi aplicado.`);
      }
      if (manifest.strictMemberCounts && (members.clubs.length !== competition.expected || uniqueMembers.size !== competition.expected)) {
        throw new Error(`${competition.name}: esperados ${competition.expected} clubes; fonte retornou ${members.clubs.length}. Nada foi aplicado.`);
      }
      if (!members.clubs.length) throw new Error(`${competition.name}: lista de participantes vazia. Nada foi aplicado.`);
      checkpoint.snapshot.competitions!.push({ ...season, division: competition.division, country: competition.country, level: competition.level, type: competition.type, tier: competition.tier });
      for (const club of members.clubs) {
        if (seen.has(club.id)) continue;
        seen.add(club.id);
        checkpoint.members.push({ ...club, competitionId: competition.id });
      }
    }
    if (!checkpoint.members.length) throw new Error("Nenhum participante encontrado nas competições do manifesto. Nada foi aplicado.");
    await options.save?.(checkpoint);
  }
  // Rebuild the pending list on every run; older checkpoints need no migration.
  const issues = new Map<string, LiveCollectionIssue>();
  const skippedIds = new Set((checkpoint.skipped ?? []).map(item => item.clubId));
  const saveProgress = async () => {
    checkpoint!.issues = [...issues.values()];
    await options.save?.(checkpoint!);
  };
  const collectMember = async (member: LiveCheckpoint["members"][number], finalAttempt = false) => {
    options.signal?.throwIfAborted();
    const competition = checkpoint!.snapshot.competitions!.find(c => c.id === member.competitionId);
    if (!competition) throw new Error("Manifesto de competições inválido. Reinicie a coleta.");
    progress(`${countLabel()} clubes válidos · ${issues.size} pendência(s) — ${finalAttempt ? "Revisão final" : competition.name}: ${member.name}…`);
    try {
      const club = transfermarktSnapshotSchema.shape.clubs.element.parse(await request({ action: "club", club: member.id, season: competition.seasonId }));
      options.signal?.throwIfAborted();
      if (club.id !== member.id) throw new Error("Identidade do clube divergente.");
      if (member.expectedPlayerIds?.some(id => !club.players.some(player => player.id === id))) throw new Error("O elenco retornado não contém todos os jogadores do arquivo; revisão necessária.");
      // Fora do Brasil a fonte lista clubes de copas amadoras sem elenco utilizável.
      // Eles não entram no catálogo (não formariam time no jogo), mas também não bloqueiam a coleta.
      if (!manifest.strictMemberCounts && club.players.length < 11) {
        checkpoint!.skipped = [...(checkpoint!.skipped ?? []).filter(item => item.clubId !== member.id), { clubId: member.id, clubName: member.name, reason: `Elenco indisponível na fonte (${club.players.length} jogador(es)).` }];
        skippedIds.add(member.id);
        issues.delete(member.id);
        progress(`${member.name} ignorado: elenco indisponível na fonte (${club.players.length} jogador(es)). Continuando a coleta…`);
        await saveProgress();
        return;
      }
      checkpoint!.snapshot.clubs.push({ ...club, competitionId: competition.id, division: competition.division, country: competition.country ?? "Brasil", level: competition.level ?? 5 });
      issues.delete(member.id);
    } catch (error) {
      // A pause is not a source-data problem and must stop immediately.
      options.signal?.throwIfAborted();
      issues.set(member.id, { clubId: member.id, clubName: member.name,
        message: (error instanceof Error ? error.message : "Consulta falhou.").slice(0, 1000) });
      progress(`${countLabel()} clubes válidos · ${issues.size} pendência(s). ${member.name} separado para revisão; continuando a coleta…`);
    }
    // Storage failure is fatal, not another club issue: never pretend progress was saved.
    await saveProgress();
  };
  for (const member of checkpoint.members) {
    if (skippedIds.has(member.id) || checkpoint.snapshot.clubs.some(club => club.id === member.id)) continue;
    await collectMember(member);
  }
  // One bounded final pass, only after every remaining club has been attempted.
  const pending = checkpoint.members.filter(member => issues.has(member.id));
  for (const member of pending) await collectMember(member, true);
  const honourIssues: string[] = [];
  if (options.enrichHonours) for (const club of checkpoint.snapshot.clubs) {
    if (club.honours !== undefined) continue;
    progress(`Consultando história e galeria de títulos: ${club.name}…`);
    try { club.honours = z.array(historicalHonourSchema).parse(await request({ action: "honours", club: club.id })); }
    catch (error) { options.signal?.throwIfAborted(); honourIssues.push(`${club.name}: ${error instanceof Error ? error.message : "consulta falhou"}`); }
    await options.save?.(checkpoint);
  }
  // Verify every collected identity, even while other clubs remain pending. Missing facts
  // are deferred, never confused with "not on loan". Resumes skip confirmed identities.
  const loanIssues: string[] = [];
  if (options.enrichLoans) {
    const players = [...new Map(checkpoint.snapshot.clubs.flatMap(club => club.players).map(player => [player.id, player])).values()];
    const checked = new Set((checkpoint.loanChecks ?? []).filter(id => players.some(player => player.id === id && player.loan !== undefined)));
    for (const player of players) {
      if (checked.has(player.id)) continue;
      progress(`Contratos de empréstimo na abertura de 2026: ${checked.size}/${players.length} jogadores verificados. Consultando ${player.name}…`);
      let failed = false;
      try {
        const response = z.object({ loan: loanContractSchema.nullable() }).parse(await request({ action: "loans", player: player.id }));
        for (const club of checkpoint.snapshot.clubs) for (const other of club.players) if (other.id === player.id) other.loan = response.loan;
        checked.add(player.id);
      } catch (error) {
        if (options.signal?.aborted) { checkpoint.loanChecks = [...checked]; await options.save?.(checkpoint); throw error; }
        failed = true;
        loanIssues.push(`${player.name}: ${error instanceof Error ? error.message : "consulta falhou"}`);
      }
      checkpoint.loanChecks = [...checked];
      if (checked.size % 10 === 0 || failed) await options.save?.(checkpoint);
    }
    await options.save?.(checkpoint);
  }
  if (honourIssues.length) throw new Error(`Galerias pendentes (${honourIssues.length}); ${issues.size} clube(s) pendente(s). Progresso salvo. Use Retomar coleta para tentar os pendentes.\n${honourIssues.join("\n")}`);
  if (loanIssues.length) throw new Error(`Contratos ainda não confirmados (${loanIssues.length}); ${issues.size} clube(s) com pendências de elenco. O progresso foi salvo; use Retomar coleta para tentar somente os pendentes. Nada foi aplicado.\n${loanIssues.slice(0, 20).join("\n")}`);
  if (issues.size) {
    const details = [...issues.values()].map(issue => `• ${issue.clubName}: ${issue.message}`).join("\n");
    throw new Error(`Coleta concluída com pendências: ${countLabel()} clubes válidos, ${issues.size} clube(s) pendente(s). Os clubes válidos foram salvos para retomar, mas o catálogo ainda não foi alterado.\n${details}\nUse Retomar coleta para tentar somente os clubes pendentes após corrigir os dados na fonte.`);
  }
  progress(`${countLabel()} clubes coletados.${checkpoint.skipped?.length ? ` ${checkpoint.skipped.length} clube(s) sem elenco na fonte foram ignorados.` : ""} Validando identidades e elencos completos…`);
  return transfermarktSnapshotSchema.parse(checkpoint.snapshot);
}
