import { tacticalFixture } from "./simulation/tactical-fixture";
import { applyDiscipline, assertMatchReport, assertParticipantsEligible, copyDiscipline, servedBans, type Discipline, type MatchReport } from "./simulation/matches";
import { playerEligible } from "./simulation/players";
import { advanceTournaments } from "./tournament-progression";
import { buildRegisteredTournament, type TournamentRegistration } from "./tournament-schedule";
import { applyBrazilianCalendar } from "./brazilian-calendar";
import type { CareerSave, EditorDatabase } from "./editor-data";
import type { DivisionKey } from "./mock-data";
import { southAmerica2026Competitions } from "../importer/transfermarkt-regions";
import { otherScore, seededRandom } from "./live-match";
import { buildSaTournament, getSaCompetitionFormat } from "./sa-formats";
import { buildContinentalSeasonFixtures, buildWorldContinentalSeasonFixtures, continentalClubIdsForSeason, sanitizeQualification, simpleContinentalCalendar } from "./continental";

export type SeasonCompetitionType = "league" | "state" | "cup" | "continental";
export type SeasonFixtureStatus = "scheduled" | "locked" | "played" | "cancelled";

export type SeasonPlayerContribution = {
  playerId: string;
  playerName: string;
  clubId: string;
  goals: number;
  assists: number;
  rating: number | null;
  minutes: number;
};

export type SeasonFixture = {
  id: string;
  competitionId: string;
  competitionName: string;
  type: SeasonCompetitionType;
  division?: DivisionKey;
  state?: string;
  season: number;
  competitionRound: number;
  calendarRound: number;
  /** ISO civil date generated inside a CBF planning window, not an official fixture. */
  scheduledDate?: string;
  dateSource?: "cbf-window" | "projection";
  stage?: "groups" | "second-groups" | "knockout" | "access-playoff" | "relegation";
  groupName?: string;
  knockoutStage?: number;
  tieIndex?: number;
  leg?: number;
  roundLabel: string;
  homeClubId: string;
  home: string;
  awayClubId: string;
  away: string;
  status: SeasonFixtureStatus;
  homeScore?: number;
  awayScore?: number;
  /** Winner decided by a shootout when a knockout tie is level. */
  winnerClubId?: string;
  playerContributions?: SeasonPlayerContribution[];
  report?: MatchReport;
};

export type CareerSeason = {
  version: 1;
  scope?: "career" | "domestic-world";
  tournaments?: TournamentRegistration[];
  promotedClubIds?: string[];
  serieDRetainedClubIds?: string[];
  stateRelegatedClubIds?: string[];
  calendarVersion?: number;
  /** Results earned under a previous manager, excluded from this appointment's confidence. */
  priorAppointmentFixtureIds?: string[];
  calendarIssues?: string[];
  season: number;
  clubId: string;
  clubName: string;
  division: DivisionKey;
  state?: string;
  fixtures: SeasonFixture[];
};

export type CompetitionStanding = {
  club: string;
  clubId: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
};

const stateByClubName: Record<string, string> = {
  Flamengo: "Rio de Janeiro",
  Botafogo: "Rio de Janeiro",
  Palmeiras: "São Paulo",
  Corinthians: "São Paulo",
  Santos: "São Paulo",
  Cruzeiro: "Minas Gerais",
  Grêmio: "Rio Grande do Sul",
  Bahia: "Bahia",
};

export function resolveClubState(club: { name: string; state?: string | null }): string | undefined {
  const explicit = club.state?.trim();
  return explicit || stateByClubName[club.name];
}

function fixtureId(season: number, competitionId: string, round: number, homeId: string, awayId: string) {
  return `${season}:${competitionId}:${round}:${homeId}:${awayId}`;
}

type FixtureGroup = { type: SeasonCompetitionType; competitionId: string; round: number; fixtures: SeasonFixture[] };

function makeFixture(input: Omit<SeasonFixture, "id" | "status">): SeasonFixture {
  return {
    ...input,
    id: fixtureId(input.season, input.competitionId, input.competitionRound, input.homeClubId, input.awayClubId),
    status: "scheduled",
  };
}

/** Circle scheduling gives every club one match per round and one home/away game per pair. */
export function buildRoundRobinGroups(input: {
  clubs: { id: string; name: string }[];
  season: number;
  competitionId: string;
  competitionName: string;
  type: "league" | "state";
  division?: DivisionKey;
  state?: string;
  doubleRoundRobin?: boolean;
}): FixtureGroup[] {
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
        ...(input.division ? { division: input.division } : {}),
        ...(input.state ? { state: input.state } : {}),
        season: input.season,
        competitionRound: round,
        calendarRound: 0,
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
  const groups: FixtureGroup[] = firstLeg.map((fixtures, index) => ({
    type: input.type,
    competitionId: input.competitionId,
    round: index + 1,
    fixtures,
  }));
  if (input.doubleRoundRobin) {
    firstLeg.forEach((fixtures, index) => {
      const round = rounds + index + 1;
      groups.push({
        type: input.type,
        competitionId: input.competitionId,
        round,
        fixtures: fixtures.map((fixture) => makeFixture({
          competitionId: fixture.competitionId,
          competitionName: fixture.competitionName,
          type: fixture.type,
          ...(fixture.division ? { division: fixture.division } : {}),
          ...(fixture.state ? { state: fixture.state } : {}),
          season: fixture.season,
          competitionRound: round,
          calendarRound: 0,
          roundLabel: `${round}ª rodada`,
          homeClubId: fixture.awayClubId,
          home: fixture.away,
          awayClubId: fixture.homeClubId,
          away: fixture.home,
        })),
      });
    });
  }
  return groups;
}

export function clubStrength(database: EditorDatabase, clubId: string,date?:string) {
  const players = database.players.filter((player) => player.clubId === clubId && playerEligible(player,date));
  return players.length ? players.reduce((sum, player) => sum + player.overall + (player.condition ? (player.energy-80)*.04+(player.condition.morale-50)*.03 : 0), 0) / players.length : 65;
}

function fixtureSeed(fixture: SeasonFixture) {
  let seed = 2166136261;
  for (const character of `${fixture.season}|${fixture.id}`) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
  return seed >>> 0;
}

/** The same deterministic goal sequence is used live and when a fixture is settled. */
export function backgroundFixtureScore(fixture: SeasonFixture, minute: number, homeStrength: number, awayStrength: number): [number, number] {
  return otherScore(
    fixture.home,
    fixture.away,
    fixtureSeed(fixture),
    minute,
    homeStrength,
    awayStrength,
  );
}

export function simulateFixture(database: EditorDatabase, fixture: SeasonFixture, discipline:Discipline=new Map()): SeasonFixture {
  if(fixture.status==="played")return fixture;
  const result=tacticalFixture(database,fixture,discipline);
  applyDiscipline(discipline,result);return result;
}

function cupRoundLabel(participantCount: number, round: number) {
  if (participantCount === 2) return "Final";
  if (participantCount === 4) return "Semifinal";
  if (participantCount === 8) return "Quartas de final";
  if (participantCount === 16) return "Oitavas de final";
  if (participantCount === 32) return "16 avos de final";
  if (participantCount === 64) return "32 avos de final";
  return `${round}ª fase`;
}

function buildCupGroups(database: EditorDatabase, managerClubId: string, season: number): FixtureGroup[] {
  const clubs = database.clubs
    .filter((club) => club.division !== "Sem divisão nacional" && club.country.toLocaleLowerCase("pt-BR") === "brasil")
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, "pt-BR"));
  if (clubs.length < 2) return [];
  const cupId = "national:Copa do Brasil";
  const groups: FixtureGroup[] = [];
  let round = 1;
  let participants = clubs.map((club) => ({ id: club.id, name: club.name }));
  while (participants.length > 1) {
    const power = 2 ** Math.floor(Math.log2(participants.length));
    const byeCount = participants.length === power ? 0 : 2 * power - participants.length;
    const byeTeams = participants.slice(0, byeCount);
    const playing = participants.slice(byeCount);
    const fixtures: SeasonFixture[] = [];
    const winners = [...byeTeams];
    for (let index = 0; index + 1 < playing.length; index += 2) {
      const home = playing[index];
      const away = playing[index + 1];
      const fixture = makeFixture({
        competitionId: cupId,
        competitionName: "Copa do Brasil",
        type: "cup",
        season,
        competitionRound: round,
        calendarRound: 0,
        roundLabel: cupRoundLabel(participants.length, round),
        homeClubId: home.id,
        home: home.name,
        awayClubId: away.id,
        away: away.name,
      });
      const isManagerMatch = home.id === managerClubId || away.id === managerClubId;
      if (isManagerMatch) {
        fixture.status = "locked";
        // A próxima fase é montada como uma projeção; só fica disponível se o clube vencer.
        winners.push({ id: managerClubId, name: home.id === managerClubId ? home.name : away.name });
      } else {
        // Simulated privately only to seed the bracket. The result is published when its round is played.
        const played = simulateFixture(database, fixture);
        const winner = played.winnerClubId === home.id ? home : away;
        fixture.status = "locked";
        winners.push(winner);
      }
      fixtures.push(fixture);
    }
    const managerFixture = fixtures.find((fixture) => fixture.homeClubId === managerClubId || fixture.awayClubId === managerClubId);
    if (managerFixture) {
      const earlier = groups.flatMap((group) => group.fixtures).some((fixture) => fixture.homeClubId === managerClubId || fixture.awayClubId === managerClubId);
      managerFixture.status = earlier ? "locked" : "scheduled";
    }
    groups.push({ type: "cup", competitionId: cupId, round, fixtures });
    participants = winners.sort((a, b) => clubs.findIndex((club) => club.id === a.id) - clubs.findIndex((club) => club.id === b.id));
    round += 1;
  }
  return groups;
}

function simpleForeignCalendar(fixtures: SeasonFixture[], seasonYear: number): SeasonFixture[] {
  const DAY = 86_400_000;
  const yearStart = Math.floor(Date.parse(`${seasonYear}-01-15T12:00:00Z`) / DAY);
  const byKey = new Map<string, SeasonFixture[]>();
  for (const f of fixtures) {
    const key = `${f.competitionId}::${f.competitionRound}`;
    byKey.set(key, [...(byKey.get(key) ?? []), f]);
  }
  const keys = [...byKey.keys()].sort((a, b) => {
    const [ca, ra] = a.split("::"); const [cb, rb] = b.split("::");
    return ca.localeCompare(cb) || Number(ra) - Number(rb);
  });
  const dated = new Map<string, SeasonFixture>();
  const offsetByComp = new Map<string, number>();
  let globalIndex = 0;
  for (const key of keys) {
    const [compId] = key.split("::");
    if (!offsetByComp.has(compId)) { offsetByComp.set(compId, globalIndex); }
    // Space rounds by 7 days within competition; stagger competitions by 1 day to reduce same-day conflicts.
    const compOffset = [...offsetByComp.keys()].indexOf(compId);
    const roundInComp = Number(key.split("::")[1]);
    const day = yearStart + (roundInComp - 1) * 7 + (compOffset % 3);
    globalIndex++;
    const iso = new Date(day * DAY).toISOString().slice(0, 10);
    for (const f of byKey.get(key) ?? []) {
      dated.set(f.id, { ...f, scheduledDate: iso, calendarRound: day - yearStart + 1, dateSource: "projection" });
    }
  }
  return fixtures.map((f) => dated.get(f.id) ?? f);
}

function buildSeasonContinentals(database: EditorDatabase, clubId: string, season: number, scope: "career" | "domestic-world", options?: { save?: CareerSave; previousSeason?: CareerSeason }) {
  const qualification = sanitizeQualification(database, continentalClubIdsForSeason(database, season, options?.previousSeason, options?.save));
  const built = scope === "domestic-world"
    ? buildWorldContinentalSeasonFixtures({ database, season, qualification, managerClubId: clubId })
    : buildContinentalSeasonFixtures({ database, season, qualification, managerClubId: clubId });
  // Give continental fixtures a simple calendar; Brazilian calendar will be applied later for BR clubs.
  built.fixtures = simpleContinentalCalendar(built.fixtures, season);
  return built;
}

export function createCareerSeason(database: EditorDatabase, clubId: string, season: number, scope: "career" | "domestic-world" = "career", options?: { save?: CareerSave; previousSeason?: CareerSeason }): CareerSeason | null {
  const managedClub = database.clubs.find((club) => club.id === clubId);
  if (!managedClub) return null;
  if (managedClub.division === "Sem divisão nacional") {
    const country = managedClub.country;
    const sourceId = managedClub.sourceCompetitionId;
    const sourceCompetition = sourceId ? southAmerica2026Competitions.find((competition) => competition.id === sourceId) : undefined;
    const competitionClubs = sourceCompetition
      ? database.clubs.filter((club) => club.sourceCompetitionId === sourceId)
      : database.clubs.filter((club) => club.country === country && club.division === "Sem divisão nacional" && !club.sourceCompetitionId);
    // Backward compat: older saves without sourceCompetitionId keep the country aggregate.
    const fallbackClubs = !sourceCompetition && !sourceId
      ? database.clubs.filter((club) => club.country === country && club.division === "Sem divisão nacional")
      : competitionClubs;
    const participants = fallbackClubs.length >= 2 ? fallbackClubs : competitionClubs;
    if (participants.length < 2) return null;
    const competitionId = sourceCompetition ? `league:${country}:${sourceCompetition.id}` : `league:${country}:Principal`;
    const competitionName = sourceCompetition?.name ?? `Liga Nacional · ${country}`;
    const saFormat = sourceCompetition ? getSaCompetitionFormat(sourceCompetition.id) : undefined;
    const continental = buildSeasonContinentals(database, clubId, season, scope, options);
    if (sourceCompetition && saFormat) {
      const built = buildSaTournament(database, season, competitionId, competitionName, sourceCompetition.id, clubId);
      if (built) {
        const fixtures = simpleForeignCalendar([...built.fixtures, ...continental.fixtures], season);
        return { version: 1, scope, tournaments: [built.registration as unknown as import("./tournament-schedule").TournamentRegistration, ...continental.tournaments as unknown as import("./tournament-schedule").TournamentRegistration[]], season, clubId, clubName: managedClub.name, division: managedClub.division, fixtures };
      }
    }
    // Fallback: simple round-robin when no SA format is defined.
    const groups = buildRoundRobinGroups({
      clubs: participants, season, competitionId, competitionName,
      type: "league", doubleRoundRobin: participants.length <= 20,
    });
    const fixtures = simpleForeignCalendar([...groups.flatMap((g) => g.fixtures), ...continental.fixtures], season);
    return { version: 1, scope, tournaments: continental.tournaments.length ? continental.tournaments as unknown as import("./tournament-schedule").TournamentRegistration[] : undefined, season, clubId, clubName: managedClub.name, division: managedClub.division, fixtures };
  }
  const state = resolveClubState(managedClub);
  const brazilianClubs = database.clubs.filter(club => club.division !== "Sem divisão nacional" && club.country.toLocaleLowerCase("pt-BR") === "brasil");
  const leagueId = `league:Brasil:${managedClub.division}`;
  const stateId = state ? `state:${state}` : "";
  // Plan the whole domestic world before selecting the manager's competitions.
  // Otherwise selecting a different state changes league dates through local conflicts.
  const tournaments: TournamentRegistration[] = [];
  const registered = (id: string, name: string, state?: string): FixtureGroup[] | null => {
    const built = buildRegisteredTournament(database, season, id, name, state);
    if (!built) return null;
    tournaments.push(built.registration);
    const rounds = new Map<number, SeasonFixture[]>();
    for (const f of built.fixtures) rounds.set(f.competitionRound, [...(rounds.get(f.competitionRound) ?? []), f]);
    return [...rounds].map(([round, fixtures]) => ({ type: fixtures[0].type, competitionId: id, round, fixtures }));
  };
  const leagueGroups = [...new Set(brazilianClubs.map(club => club.division))].sort().flatMap(division => (division === "Série D" ? registered(`league:Brasil:${division}`, `Brasileirão ${division}`) : null) ?? buildRoundRobinGroups({
    clubs: brazilianClubs.filter(club => club.division === division), season,
    competitionId: `league:Brasil:${division}`, competitionName: `Brasileirão ${division}`,
    type: "league", division, doubleRoundRobin: true,
  }));
  const states = [...new Set(brazilianClubs.map(resolveClubState).filter((value): value is string => !!value))].sort();
  const stateGroups = states.flatMap(state => registered(`state:${state}`, stateCompetitionName(state), state) ?? buildRoundRobinGroups({
    clubs: brazilianClubs.filter(club => resolveClubState(club) === state), season,
    competitionId: `state:${state}`, competitionName: stateCompetitionName(state), type: "state", state,
  }));
  const cupGroups = buildCupGroups(database, clubId, season);
  const groups = [...leagueGroups, ...stateGroups, ...cupGroups].sort((a, b) => a.round - b.round || typePriority(a.type) - typePriority(b.type));
  const fixtures: SeasonFixture[] = [];
  const firstManagerCupRound = cupGroups.flatMap((group) => group.fixtures)
    .filter((fixture) => fixture.homeClubId === clubId || fixture.awayClubId === clubId)
    .reduce((earliest, fixture) => Math.min(earliest, fixture.competitionRound), Number.POSITIVE_INFINITY);
  let calendarRound = 0;
  let previousKey = "";
  for (const group of groups) {
    const key = `${group.type}:${group.competitionId}:${group.round}`;
    if (key !== previousKey) calendarRound += 1;
    previousKey = key;
    for (const fixture of group.fixtures) {
      const scheduled = { ...fixture, calendarRound };
      if (group.type === "cup") {
        const userTie = fixture.homeClubId === clubId || fixture.awayClubId === clubId;
        if (group.round < firstManagerCupRound) {
          // Background matches are settled when their calendar day is reached, never before kick-off.
          scheduled.status = "scheduled";
        } else if (group.round === firstManagerCupRound) {
          scheduled.status = "scheduled";
        } else {
          scheduled.status = "locked";
        }
        if (userTie && group.round > firstManagerCupRound) scheduled.status = "locked";
      }
      fixtures.push(scheduled);
    }
  }
  const continental = buildSeasonContinentals(database, clubId, season, scope, options);
  tournaments.push(...continental.tournaments as unknown as import("./tournament-schedule").TournamentRegistration[]);
  fixtures.push(...continental.fixtures);
  const planned = applyBrazilianCalendar({ version: 1, tournaments, season, clubId, clubName: managedClub.name, division: managedClub.division, ...(state ? { state } : {}), fixtures });
  const isManagerContinental = (f: SeasonFixture) => f.type === "continental" && (f.homeClubId === clubId || f.awayClubId === clubId);
  const careerFixtures = scope==="domestic-world" ? planned.fixtures : planned.fixtures.filter(f => f.competitionId === leagueId || f.competitionId === stateId || f.type === "cup" || isManagerContinental(f));
  const competitionNames = new Set(careerFixtures.map(f => f.competitionName));
  return { ...planned, scope, tournaments: tournaments.filter(t => careerFixtures.some(f => f.competitionId === t.competitionId)), fixtures: careerFixtures, calendarIssues: planned.calendarIssues?.filter(name => competitionNames.has(name)) };
}

function typePriority(type: SeasonCompetitionType) {
  return type === "league" ? 0 : type === "state" ? 1 : type === "continental" ? 2 : 3;
}

export function stateCompetitionName(state: string) {
  const names: Record<string, string> = {
    "São Paulo": "Campeonato Paulista",
    "Rio de Janeiro": "Campeonato Carioca",
    "Minas Gerais": "Campeonato Mineiro",
    "Rio Grande do Sul": "Campeonato Gaúcho",
    Bahia: "Campeonato Baiano",
    Paraná: "Campeonato Paranaense",
    "Santa Catarina": "Campeonato Catarinense",
    Pernambuco: "Campeonato Pernambucano",
    Ceará: "Campeonato Cearense",
  };
  return names[state] ?? `Campeonato Estadual · ${state}`;
}

export function nextCareerFixture(season: CareerSeason | null | undefined): SeasonFixture | null {
  if (!season) return null;
  return season.fixtures
    .filter((fixture) => fixture.status === "scheduled" && (!season.calendarVersion || !!fixture.scheduledDate) && (fixture.homeClubId === season.clubId || fixture.awayClubId === season.clubId))
    .sort((a, b) => a.calendarRound - b.calendarRound || a.competitionRound - b.competitionRound)[0] ?? null;
}

export function completeCareerFixture(
  season: CareerSeason,
  fixtureId: string,
  score: { home: number; away: number; winnerClubId?: string; playerContributions?: SeasonPlayerContribution[]; report?:MatchReport },
  database: EditorDatabase,
): CareerSeason {
  const fixture = season.fixtures.find((item) => item.id === fixtureId);
  if (!fixture || fixture.status !== "scheduled" || (season.calendarVersion && !fixture.scheduledDate)) return season;
  if(!Number.isSafeInteger(score.home) || !Number.isSafeInteger(score.away) || score.home<0 || score.away<0 || score.home>100 || score.away>100) throw new Error("Placar inválido.");
  const discipline=copyDiscipline(season);
  const winnerClubId = fixture.type === "cup"
    ? score.winnerClubId ?? (score.home > score.away ? fixture.homeClubId : score.away > score.home ? fixture.awayClubId : seededRandom(`${fixture.id}|penalties`)() < 0.5 ? fixture.homeClubId : fixture.awayClubId)
    : fixture.stage === "knockout" || fixture.stage === "access-playoff" ? score.winnerClubId : undefined;
  const updates=new Map([...season.fixtures].sort((a,b)=>(a.scheduledDate ?? "").localeCompare(b.scheduledDate ?? "") || a.calendarRound-b.calendarRound || a.id.localeCompare(b.id)).map((item) => {
    if (item.id === fixtureId) {
      const played:SeasonFixture={...item,status:"played",homeScore:score.home,awayScore:score.away,...(winnerClubId?{winnerClubId}:{}),playerContributions:score.playerContributions ?? [],...(score.report?{report:{...score.report,servedBans:servedBans(database,item,discipline)}}:{})};
      if(played.report){assertParticipantsEligible(played,database,discipline);assertMatchReport(played);applyDiscipline(discipline,played);}
      return played;
    }
    const dueCupBackground = item.type === "cup" && item.status === "locked" && item.homeClubId !== season.clubId && item.awayClubId !== season.clubId && item.calendarRound <= fixture.calendarRound;
    const dueScheduled = item.status === "scheduled" && item.calendarRound <= fixture.calendarRound;
    if ((dueCupBackground || dueScheduled) && (!season.calendarVersion || item.scheduledDate)) {
      const sim = simulateFixture(database, item, discipline);
      if ((sim.type === "cup" || sim.stage === "knockout" || sim.stage === "access-playoff") && sim.homeScore === sim.awayScore && !sim.winnerClubId) {
        return { ...sim, winnerClubId: seededRandom(`${sim.id}|penalties`)() < 0.5 ? sim.homeClubId : sim.awayClubId };
      }
      return sim;
    }
    return item;
  }).map(item=>[item.id,item]));
  const settled=season.fixtures.map(item=>updates.get(item.id)!);
  if (fixture.type === "cup") {
    const managerWon = winnerClubId === season.clubId;
    if (!managerWon) {
      for (let index = 0; index < settled.length; index += 1) {
        const item = settled[index];
        if (item.competitionId === fixture.competitionId && item.competitionRound > fixture.competitionRound && (item.homeClubId === season.clubId || item.awayClubId === season.clubId) && item.status !== "played") settled[index] = { ...item, status: "cancelled" };
      }
    } else {
      const nextRound = fixture.competitionRound + 1;
      for (let index = 0; index < settled.length; index += 1) {
        const item = settled[index];
        if (item.competitionId === fixture.competitionId && item.competitionRound === nextRound && item.status === "locked") {
          settled[index] = { ...item, status: "scheduled" };
        }
      }
    }
  }
  let advanced = advanceTournaments({ ...season, fixtures: settled }, database);
  // A manager can already have been eliminated: advance CPU phases due before the current date.
  for (let pass = 0; pass < 16; pass++) {
    let changed = false;
    const cutoff = fixture.calendarRound;
    const fixtures = advanced.fixtures.map(f => {
      if (f.status !== "scheduled" || f.calendarRound > cutoff || !f.scheduledDate || f.homeClubId === season.clubId || f.awayClubId === season.clubId) return f;
      if (f.homeClubId.startsWith("pending:") || f.awayClubId.startsWith("pending:")) return f;
      changed = true;
      const sim = simulateFixture(database, f, discipline);
      if ((sim.type === "cup" || sim.stage === "knockout" || sim.stage === "access-playoff") && sim.homeScore === sim.awayScore && !sim.winnerClubId) {
        return { ...sim, winnerClubId: seededRandom(`${sim.id}|penalties`)() < 0.5 ? sim.homeClubId : sim.awayClubId };
      }
      return sim;
    });
    if (!changed) break;
    advanced = advanceTournaments({ ...advanced, fixtures }, database);
  }
  // Invariant: never expose a playable fixture with unresolved participants.
  if (advanced.fixtures.some(f => f.status === "scheduled" && (f.homeClubId.startsWith("pending:") || f.awayClubId.startsWith("pending:")))) {
    advanced = { ...advanced, fixtures: advanced.fixtures.map(f => f.status === "scheduled" && (f.homeClubId.startsWith("pending:") || f.awayClubId.startsWith("pending:")) ? { ...f, status: "locked" as const } : f) };
  }
  return advanced;
}

export function getCompetitionStandings(fixtures: SeasonFixture[], competitionId: string, clubIds?: string[], stage: SeasonFixture["stage"] = "groups"): CompetitionStanding[] {
  const rows = new Map<string, CompetitionStanding>();
  const ensure = (clubId: string, club: string) => {
    let row = rows.get(clubId);
    if (!row) {
      row = { club, clubId, played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, points: 0 };
      rows.set(clubId, row);
    }
    return row;
  };
  for (const fixture of fixtures.filter((item) => item.competitionId === competitionId && (!item.stage || item.stage === stage))) {
    ensure(fixture.homeClubId, fixture.home);
    ensure(fixture.awayClubId, fixture.away);
    if (fixture.status !== "played" || fixture.homeScore === undefined || fixture.awayScore === undefined) continue;
    const home = ensure(fixture.homeClubId, fixture.home);
    const away = ensure(fixture.awayClubId, fixture.away);
    home.played += 1;
    away.played += 1;
    home.goalsFor += fixture.homeScore;
    home.goalsAgainst += fixture.awayScore;
    away.goalsFor += fixture.awayScore;
    away.goalsAgainst += fixture.homeScore;
    if (fixture.homeScore > fixture.awayScore) { home.wins += 1; home.points += 3; away.losses += 1; }
    else if (fixture.homeScore < fixture.awayScore) { away.wins += 1; away.points += 3; home.losses += 1; }
    else { home.draws += 1; away.draws += 1; home.points += 1; away.points += 1; }
  }
  const compare = (a: CompetitionStanding, b: CompetitionStanding) => b.points-a.points || b.wins-a.wins || (b.goalsFor-b.goalsAgainst)-(a.goalsFor-a.goalsAgainst) || b.goalsFor-a.goalsFor;
  const result = [...rows.values()].filter(row => !clubIds || clubIds.includes(row.clubId)).sort((a,b) => compare(a,b) || a.club.localeCompare(b.club,"pt-BR"));
  const registered = fixtures.some(f => f.competitionId === competitionId && f.stage === stage);
  if (!registered) return result;
  for (let start = 0; start < result.length;) {
    let end = start+1;
    while (end < result.length && compare(result[start],result[end]) === 0) end++;
    const tied = result.slice(start,end);
    const direct = new Map<string,number>();
    if (tied.length === 2 && ["league:Brasil:Série D","state:Minas Gerais","state:Ceará"].includes(competitionId)) {
      for (const f of fixtures.filter(f => f.competitionId === competitionId && f.stage === stage && f.status === "played" && tied.some(r => r.clubId === f.homeClubId) && tied.some(r => r.clubId === f.awayClubId))) {
        direct.set(f.homeClubId,(direct.get(f.homeClubId) ?? 0)+(f.homeScore ?? 0)-(f.awayScore ?? 0));
        direct.set(f.awayClubId,(direct.get(f.awayClubId) ?? 0)+(f.awayScore ?? 0)-(f.homeScore ?? 0));
      }
    }
    // Cards are not recorded for CPU fixtures yet. Remaining ties use a seeded in-game draw,
    // never an alphabetical sporting advantage; this limitation is documented in the REC audit.
    const draw = (id: string) => seededRandom(`${fixtures[0]?.season}:${competitionId}:table-draw:${id}`)();
    tied.sort((a,b) => (direct.get(b.clubId) ?? 0)-(direct.get(a.clubId) ?? 0) || draw(a.clubId)-draw(b.clubId));
    result.splice(start,tied.length,...tied); start = end;
  }
  return result;
}

export function getCompetitionPlayerStats(fixtures: SeasonFixture[], competitionId: string) {
  const stats = new Map<string, SeasonPlayerContribution & { club: string; played: number; ratingTotal: number; ratedGames: number }>();
  const clubNames = new Map<string, string>();
  for (const fixture of fixtures) {
    clubNames.set(fixture.homeClubId, fixture.home);
    clubNames.set(fixture.awayClubId, fixture.away);
    if (fixture.competitionId !== competitionId || fixture.status !== "played") continue;
    for (const contribution of fixture.playerContributions ?? []) {
      const key = `${contribution.clubId}:${contribution.playerId}`;
      const row = stats.get(key) ?? { ...contribution, goals: 0, assists: 0, minutes: 0, rating: null, club: clubNames.get(contribution.clubId) ?? "Clube", played: 0, ratingTotal: 0, ratedGames: 0 };
      row.goals += contribution.goals;
      row.assists += contribution.assists;
      row.minutes += contribution.minutes;
      if (contribution.minutes > 0) row.played += 1;
      if (contribution.rating !== null) { row.ratingTotal += contribution.rating; row.ratedGames += 1; }
      stats.set(key, row);
    }
  }
  return [...stats.values()].map((row) => ({ ...row, rating: row.ratedGames ? row.ratingTotal / row.ratedGames : null }))
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.playerName.localeCompare(b.playerName, "pt-BR"));
}

export function playerContributionsFromMatch(input: {
  database: EditorDatabase;
  clubId: string;
  squad: { id: number; sourceId?: string; name: string }[];
  events: { scorerId?: number; assistId?: number; scene?: { team: "home" | "away" }; card?: string }[];
  side?: "home" | "away";
  participation: Record<number, { entered: number; left?: number }>;
  ratings: Record<number, number>;
}): SeasonPlayerContribution[] {
  const clubPlayers = input.database.players.filter((player) => player.clubId === input.clubId && playerEligible(player));
  const bySourceId = new Map(clubPlayers.map((player) => [player.id, player]));
  const result = new Map<string, SeasonPlayerContribution>();
  const add = (playerId: number, field: "goals" | "assists") => {
    const player = input.squad.find((item) => item.id === playerId);
    if (!player) return;
    const source = player.sourceId ? bySourceId.get(player.sourceId) : undefined;
    const key = source?.id ?? `${input.clubId}:${player.id}`;
    const current = result.get(key) ?? {
      playerId: source?.id ?? `${input.clubId}:${player.id}`, playerName: player.name, clubId: input.clubId,
      goals: 0, assists: 0, rating: input.ratings[player.id] ?? null,
      minutes: Math.max(0, (input.participation[player.id]?.left ?? 90) - (input.participation[player.id]?.entered ?? 90)),
    };
    current[field] += 1;
    result.set(key, current);
  };
  for (const event of input.events) {
    if (event.scene?.team !== (input.side ?? "home")) continue;
    if (event.scorerId !== undefined) add(event.scorerId, "goals");
    if (event.assistId !== undefined) add(event.assistId, "assists");
  }
  for (const [idText, stint] of Object.entries(input.participation)) {
    const id = Number(idText);
    const player = input.squad.find((item) => item.id === id);
    if (!player) continue;
    const source = player.sourceId ? bySourceId.get(player.sourceId) : undefined;
    const key = source?.id ?? `${input.clubId}:${id}`;
    const current = result.get(key) ?? { playerId: source?.id ?? `${input.clubId}:${id}`, playerName: player.name, clubId: input.clubId, goals: 0, assists: 0, rating: input.ratings[id] ?? null, minutes: 0 };
    current.minutes = Math.max(0, (stint.left ?? 90) - stint.entered);
    current.rating = input.ratings[id] ?? current.rating;
    result.set(key, current);
  }
  return [...result.values()];
}

/** Simulate the new club's earlier games under its former coach, never replay them for the user. */
export function advanceSeasonBeforeDate(season: CareerSeason, date: string, database: EditorDatabase): CareerSeason {
  let next = season;
  for (let attempts = 0; attempts < season.fixtures.length; attempts++) {
    const due = next.fixtures.filter(f => f.status === "scheduled" && f.scheduledDate && f.scheduledDate < date)
      .sort((a, b) => a.calendarRound - b.calendarRound || a.id.localeCompare(b.id))[0];
    if (!due) break;
    const score = simulateFixture(database, due,copyDiscipline(next));
    next = completeCareerFixture(next, due.id, { home: score.homeScore!, away: score.awayScore!, winnerClubId: score.winnerClubId, playerContributions: score.playerContributions,report:score.report }, database);
  }
  return next;
}

/** Structural upgrade only before any match. Never erase or reinterpret earned results. */
export function upgradeUnplayedSeason(season: CareerSeason, database: EditorDatabase): CareerSeason {
  if (season.tournaments || season.fixtures.some(f => f.status === "played")) return season;
  return createCareerSeason(database, season.clubId, season.season) ?? season;
}
