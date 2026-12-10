/**
 * The World Director: a whole world from the campaign settings and seed. It picks the genres (Random Everything picks
 * a coherent pair), finds the bridge that explains a mix, then builds the era and technology (or magic), the
 * geography and regions, the places (as the map generator's place kinds), the groups and how they stand with each
 * other, the creatures that can live there, the central threat with its rules, the history before day 1 and the
 * world's rules. Every element goes through the compatibility engine; rejected ones are left out with a reason.
 *
 * Pure and seeded: the same settings always make the same world.
 */
import { Rng, hashString } from '../../music/rng';
import { placeKindById } from '../generator/places';
import { yearsBefore, makeCalendar } from './calendar';
import { checkElement, climateFits, findBridge, hasSpecificBridge, WEAPON_NEEDS } from './compat';
import { HORROR_KINDS, horrorNeeds, horrorThreat, makeHorror, PERCEPTION_RULE } from './horror';
import { Namer } from './names';
import { makeOutbreak, outbreakThreat } from './outbreak';
import { WORLDS, type PlaceSeed, type ThreatSeed, type WorldGrammar } from './worlddata';
import {
  GENRE_IDS,
  MINUTES_PER_DAY,
  type CampaignSettings,
  type CompatFinding,
  type EcologyEntry,
  type Faction,
  type GenreId,
  type HistoryEvent,
  type HorrorKind,
  type MagicRules,
  type Place,
  type Stance,
  type TechLevel,
  type Threat,
  type World,
} from './types';

/** A place seed's kind → the map generator's place kind (generator/places.ts), per genre. */
// prettier-ignore
const LVL_KIND: Record<GenreId, Record<string, string>> = {
  zombie: { hospital: 'hospital', 'quarantine-zone': 'quarantine_zone', farm: 'farmstead', lab: 'lab', prison: 'prison', suburb: 'suburb', mall: 'mall', industrial: 'chemical_plant', 'mountain-town': 'settlement', 'survivor-camp': 'settlement', bunker: 'bunker', 'evacuation-route': 'ruined_highway', 'transit-hub': 'transit_hub', 'military-base': 'weapons_depot', airport: 'airport', ship: 'ship', 'city-underground': 'water_treatment' },
  horror: { asylum: 'asylum', hospital: 'dark_hospital', manor: 'haunted_house', lighthouse: 'research_station', church: 'monastery', mine: 'excavation', 'research-station': 'research_station', village: 'downtown', hotel: 'hotel', sanatorium: 'asylum', vault: 'excavation' },
  military: { 'forward-base': 'forward_base', bunker: 'command_bunker', hangar: 'hangar_base', naval: 'naval_yard', prison: 'military_prison', lab: 'research_site', 'training-ground': 'training_camp', 'mountain-fort': 'border_post', town: 'downtown', radar: 'arctic_station' },
  scifi: { 'space-station': 'space_station', colony: 'research_colony', lab: 'research_colony', mine: 'mining_outpost', ship: 'starship', terraformer: 'terraform_plant', 'ai-core': 'ai_core', ruins: 'alien_world', spaceport: 'hangar_base', megacity: 'megacity' },
  fantasy: { village: 'village', castle: 'castle', 'walled-city': 'walled_town', dungeon: 'dungeon', tower: 'wizard_tower', abbey: 'cathedral', crypt: 'catacombs', forest: 'forest_trail', battlefield: 'walled_town', palace: 'castle' },
  ancient: { temple: 'temple_complex', tomb: 'tomb', city: 'citadel', palace: 'palace', harbour: 'harbour_town', workshop: 'harbour_town', 'buried-city': 'buried_city', 'sacred-site': 'temple_complex', fortress: 'citadel' },
  prehistoric: { jungle: 'jungle_valley', 'research-camp': 'research_park', 'nesting-ground': 'nesting_grounds', caves: 'cave_tribe', river: 'river_delta', lab: 'research_park', volcano: 'volcanic_valley', settlement: 'cave_tribe', 'dig-site': 'dig_site' },
  industrial: { factory: 'factory', refinery: 'refinery', 'power-plant': 'power_plant', mine: 'mine', foundry: 'foundry', warehouse: 'warehouse_district', railyard: 'rail_yard', 'chemical-plant': 'chemical_plant', 'company-town': 'downtown', 'water-works': 'water_treatment' },
  postapoc: { settlement: 'survivor_camp', 'ruined-city': 'collapsed_city', shelter: 'shelter_vault', highway: 'ruined_highway', scrapyard: 'scrap_fortress', 'power-plant': 'power_plant', mall: 'mall', bunker: 'command_bunker', farm: 'farmstead' },
  urban: { office: 'office_tower', apartments: 'apartment_block', subway: 'subway_station', hospital: 'city_hospital', mall: 'mall', 'police-station': 'government_building', docks: 'warehouse_district', construction: 'construction_site', government: 'government_building', rooftops: 'rooftops' },
  western: { 'frontier-town': 'frontier_town', 'mining-town': 'mining_town', mine: 'mine', ranch: 'ranch', railroad: 'rail_station', canyon: 'canyon_hideout', fort: 'fort', 'ghost-town': 'ghost_town', mission: 'monastery', outpost: 'frontier_town' },
  hell: { techbase: 'corrupted_base', gate: 'corrupted_base', cathedral: 'infernal_temple', fortress: 'demon_fortress', factory: 'hell_foundry', catacombs: 'catacombs', arena: 'otherworld_arena', monastery: 'fallen_abbey' },
  wilderness: { cabin: 'forest_trail', 'ranger-station': 'ranger_station', lodge: 'hunting_lodge', forest: 'forest_trail', mountain: 'mountain_pass', camp: 'hunting_lodge', 'research-outpost': 'ranger_station', river: 'river_valley', 'abandoned-town': 'ghost_town' },
};

const TECH_NOTES: Record<TechLevel, string> = {
  stone: 'People work stone, bone and wood; fire is the only power.',
  bronze: 'Bronze is rare and precious; most tools are still stone and wood. Writing belongs to scribes.',
  iron: 'Iron tools and weapons are common; news travels as fast as a horse.',
  'black-powder': 'Black powder exists but is slow and costly; most fighting is still by blade and bow.',
  steam: 'Steam drives the mills and the trains; the telegraph carries news; guns are common.',
  modern: 'Electricity, radio, cars and computers are everywhere, and everyone expects them to work.',
  'near-future': 'Machines do much of the work; drones and assistant programs are everyday things.',
  'far-future': 'People cross between worlds; air, water and power are made, not found.',
};

export const genreName = (g: GenreId): string => WORLDS[g].name;

/** Pick the genres: the settings' own, or Random Everything's coherent choice. */
function pickGenres(s: CampaignSettings, rng: Rng): { primary: GenreId; secondary: GenreId | null; random: boolean; note: CompatFinding | null } {
  const random = s.genre === 'random';
  const primary: GenreId = random ? rng.pick(GENRE_IDS) : (s.genre as GenreId);
  let secondary: GenreId | null = null;
  let note: CompatFinding | null = null;
  if (s.genre2 === 'random' || (random && s.genre2 === null && rng.chance(0.65))) {
    // Prefer genres with a specific bridge (a reason of their own), three to one.
    const others = GENRE_IDS.filter((g) => g !== primary);
    const weighted = others.flatMap((g) => (hasSpecificBridge(primary, g) ? [g, g, g] : [g]));
    const sec = rng.pick(weighted);
    secondary = sec;
    note = {
      element: 'Random Everything',
      kind: 'cultural',
      verdict: 'ok',
      reason: `Picked ${genreName(primary).toLowerCase()} as the world, with ${genreName(sec).toLowerCase()} mixed in${hasSpecificBridge(primary, sec) ? ' (they have a story of their own together)' : ''}.`,
    };
  } else if (s.genre2) secondary = s.genre2 as GenreId;
  if (secondary === primary) secondary = null;
  return { primary, secondary, random, note };
}

/** Build the world for a campaign. */
export function makeWorld(s: CampaignSettings): World {
  const rng = new Rng(hashString(`world|${s.seed}`));
  const namer = new Namer(rng.fork('names'));
  const compat: CompatFinding[] = [];
  const { primary, secondary: wanted, random, note } = pickGenres(s, rng.fork('genres'));
  if (note) compat.push(note);
  const g = WORLDS[primary];

  // Era and technology first (the bridge and every check depend on them).
  const era0 = rng.fork('era').pick(g.eras);
  // DESC: a description set somewhere modern ("a research facility", "a bunker") is not set in an age without
  // electricity: one of the genre's modern eras then, when it has one. No description: as before.
  const modernSetting = /research|laborator|lab|facility|station|bunker|reactor|power plant|hospital|subway|office|space|colony|military base|complex/.test(s.brief?.setting ?? '');
  const modernEras = g.eras.filter((e) => e.tech === 'modern' || e.tech === 'near-future' || e.tech === 'far-future');
  const era = modernSetting && !modernEras.includes(era0) && modernEras.length ? modernEras[hashString(`${s.seed}|era`) % modernEras.length] : era0;
  const tech = { level: era.tech, notes: [TECH_NOTES[era.tech]], provides: [] as string[] };
  let secondary: GenreId | null = null;
  let bridge: World['bridge'] = null;
  if (wanted) {
    const b = findBridge(primary, wanted, rng.fork('bridge'));
    compat.push(b.finding);
    if (b.bridge) {
      secondary = wanted;
      bridge = b.bridge;
    }
  }
  const sg = secondary ? WORLDS[secondary] : null;
  const w0 = { tech, primary, secondary, bridge };

  // Geography and regions.
  const geoRng = rng.fork('geography');
  const terrain = geoRng.pick(g.terrains);
  const regionCount = Math.max(1, Math.min(8, Math.ceil(s.length / 12)));
  const regions: { name: string; x: number; y: number }[] = [];
  let rx = 0;
  for (let k = 0; k < regionCount; k++) {
    regions.push({ name: namer.from(geoRng.pick(g.regions), g.style), x: rx, y: geoRng.range(-25, 25) });
    rx += geoRng.range(35, 90);
  }

  // Places: the primary genre's, and the secondary's when a bridge explains them.
  const placeRng = rng.fork('places');
  const seen = new Set<string>();
  const usable = (gr: WorldGrammar) =>
    gr.places.filter((p) => {
      const f = checkElement(w0, `${p.what} (${gr.name.toLowerCase()})`, 'technology', p.needs ?? []);
      if (!seen.has(f.element)) {
        seen.add(f.element);
        if (f.verdict !== 'ok' || p.needs?.length) compat.push(f);
      }
      return f.verdict !== 'rejected';
    });
  const pool: { seed: PlaceSeed; genre: GenreId }[] = [
    ...usable(g).map((seed) => ({ seed, genre: primary })),
    ...(sg ? usable(sg).map((seed) => ({ seed, genre: secondary! })) : []),
  ];
  const total = Math.max(3, Math.min(64, Math.ceil(s.length * 0.6) + 2));
  const perRegion = Math.ceil(total / regionCount);
  const used = new Map<PlaceSeed, number>();
  const places: Place[] = [];
  // DESC: a description that names the kind of place ("an underground research facility"): the world's places lean
  // to the ones that fit, and the campaign starts in one. No description: chosen exactly as before.
  const setWords = (s.brief?.setting ?? '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 3 && !['abandoned', 'remote', 'secret', 'old', 'isolated', 'deep'].includes(w));
  const fit = (p: { seed: PlaceSeed }) =>
    setWords.reduce(
      (n, w) =>
        n +
        (`${p.seed.what} ${p.seed.kind}`.toLowerCase().includes(w.replace(/ies$/, 'y').replace(/s$/, '')) ? 2 : 0) +
        (w === 'underground' && (p.seed.under || p.seed.spaces.includes('tunnel')) ? 1 : 0),
      0,
    );
  regions.forEach((region, ri) => {
    const here: Place[] = [];
    for (let k = 0; k < perRegion && places.length + here.length < total + 2; k++) {
      // The first region opens with an opening place, the last ends with a finale; a haven in every region.
      const want = ri === 0 && k === 0 ? 'opening' : ri === regionCount - 1 && k === perRegion - 1 ? 'finale' : k === 1 ? 'haven' : null;
      const secShare = sg ? 0.3 : 0;
      const fromSec = sg && placeRng.chance(secShare);
      let cands = pool.filter((p) => (fromSec ? p.genre === secondary : p.genre === primary));
      if (!cands.length) cands = pool;
      const best = setWords.length ? Math.max(0, ...pool.map(fit)) : 0;
      if (best >= 2 && ((ri === 0 && k === 0) || placeRng.chance(0.6))) {
        const fits = (cands.some((p) => fit(p) === best) ? cands : pool).filter((p) => fit(p) === best);
        if (fits.length) cands = fits;
      } else if (want) {
        const r = cands.filter((p) => p.seed.role === want);
        if (r.length) cands = r;
      }
      const least = Math.min(...cands.map((p) => used.get(p.seed) ?? 0));
      const pick = placeRng.pick(cands.filter((p) => (used.get(p.seed) ?? 0) === least));
      used.set(pick.seed, least + 1);
      here.push(makePlace(pick.seed, pick.genre, region, here, places.length + here.length));
    }
    places.push(...here);
  });

  function makePlace(seed: PlaceSeed, genre: GenreId, region: { name: string; x: number; y: number }, siblings: Place[], n: number): Place {
    const lk = placeKindById(LVL_KIND[genre][seed.kind] ?? seed.kind);
    const name = namer.from(placeRng.pick(seed.names), WORLDS[genre].style);
    const parent = seed.under ? siblings[siblings.length - 1] : undefined;
    const setting = lk && !lk.settings.includes(seed.setting) ? lk.settings[0] : seed.setting;
    const mix = seed.mix && (seed.mix === primary || seed.mix === secondary) && seed.mix !== genre ? seed.mix : undefined;
    return {
      id: `plc${n}`,
      name,
      what: seed.what,
      kind: lk?.id ?? seed.kind,
      theme: genre,
      setting,
      spaces: lk ? [...lk.spaces] : [...seed.spaces],
      landmark: placeRng.pick(seed.landmarks),
      history: sentences(
        placeRng
          .pick(seed.history)
          .replace(/\{name\}/g, name)
          .replace(/\{region\}/g, region.name),
      ),
      purpose: seed.purpose,
      region: region.name,
      x: parent ? parent.x : Math.round((region.x + placeRng.range(-12, 12)) * 10) / 10,
      y: parent ? parent.y : Math.round((region.y + placeRng.range(-12, 12)) * 10) / 10,
      under: parent?.id ?? '',
      role: seed.role,
      ...(mix ? { mix } : {}),
    };
  }

  // Factions: at least one the player can stand with and one against.
  const facRng = rng.fork('factions');
  const facSeeds = g.factions.filter((f) => {
    const c = checkElement(w0, f.names[0].replace(/\{root\}|\{word\}/g, '').trim() || f.kind, 'cultural', f.needs ?? []);
    if (c.verdict === 'rejected') compat.push(c);
    return c.verdict !== 'rejected';
  });
  const chosen = [...facSeeds.filter((f) => !f.hostile).slice(0, 2), ...facSeeds.filter((f) => f.hostile).slice(0, 1)];
  const extra = facSeeds.filter((f) => !chosen.includes(f));
  if (extra.length && s.length >= 5) chosen.push(facRng.pick(extra));
  if (sg) {
    const sf = sg.factions.filter((f) => checkElement(w0, f.kind, 'cultural', f.needs ?? []).verdict !== 'rejected');
    if (sf.length) chosen.push(facRng.pick(sf));
  }
  const factions: Faction[] = chosen.map((f, k) => {
    const style = (sg && sg.factions.includes(f) ? sg : g).style;
    const name = namer.from(facRng.pick(f.names), style);
    const seat = f.hostile ? places.find((p) => /deep|finale/.test(roleOf(p))) : places.find((p) => roleOf(p) === 'haven');
    return {
      id: `fac${k}`,
      name,
      kind: f.kind,
      origin: facRng.pick(f.origin),
      purpose: f.purpose,
      seat: (seat ?? places[k % places.length]).id,
      resources: f.resources,
      motive: facRng.pick(f.motive),
      strengths: f.strengths,
      weaknesses: f.weaknesses,
      internalConflict: facRng.pick(f.internal),
      goals: f.goals,
      history: facRng.pick(f.history).replace(/\{region\}/g, regions[0].name),
      relations: [],
      hostile: f.hostile,
    };
  });
  function roleOf(p: Place): string {
    const gr = WORLDS[p.theme];
    return gr.places.find((x) => (LVL_KIND[p.theme][x.kind] ?? x.kind) === p.kind && x.what === p.what)?.role ?? 'any';
  }
  // Relations, the same both ways.
  for (let a = 0; a < factions.length; a++)
    for (let b = a + 1; b < factions.length; b++) {
      const fa = factions[a];
      const fb = factions[b];
      const stance: Stance = fa.hostile !== fb.hostile ? 'enemy' : fa.hostile ? 'rival' : facRng.pick(['ally', 'trade', 'wary', 'rival'] as Stance[]);
      const why =
        stance === 'enemy'
          ? `${fa.hostile ? fa.name : fb.name} wants what ${fa.hostile ? fb.name : fa.name} holds`
          : stance === 'ally'
            ? 'they need each other to get through this'
            : stance === 'trade'
              ? 'they trade, and keep their distance'
              : stance === 'wary'
                ? 'old grievances, kept quiet for now'
                : 'they want the same thing';
      fa.relations.push({ faction: fb.id, stance, why });
      fb.relations.push({ faction: fa.id, stance, why });
    }

  // Ecology: creatures that can live in this climate (and the secondary genre's, when bridged).
  const ecology: EcologyEntry[] = [];
  for (const gr of sg ? [g, sg] : [g])
    for (const e of gr.ecology) {
      if (climateFits(e.climates, terrain.climate)) {
        const { climates: _c, ...entry } = e;
        ecology.push(entry);
      } else compat.push({ element: e.name, kind: 'ecological', verdict: 'rejected', reason: `Cannot live in a ${terrain.climate} climate.` });
    }

  // The threat.
  const thrRng = rng.fork('threat');
  let outbreak: World['outbreak'] = null;
  let horror: World['horror'] = null;
  let threat: Threat;
  const has = (x: GenreId) => primary === x || secondary === x;
  if (has('zombie')) {
    outbreak = makeOutbreak(thrRng, tech.level, s.outbreakStart, has('scifi'));
    const root = namer.placeRoot('modern');
    threat = outbreakThreat(outbreak, thrRng.pick([`the ${root} fever`, 'the Turning', 'the grey sickness', `the ${root} strain`, 'the Waking Sickness']));
  } else if (has('horror')) {
    const kinds = HORROR_KINDS.map((k) => k.id).filter((k) => checkElement(w0, k, 'narrative', horrorNeeds(k)).verdict !== 'rejected');
    const kind: HorrorKind = s.horrorKind !== 'auto' && kinds.includes(s.horrorKind) ? s.horrorKind : thrRng.pick(kinds);
    if (s.horrorKind !== 'auto' && s.horrorKind !== kind)
      compat.push({
        element: `${s.horrorKind} horror`,
        kind: 'narrative',
        verdict: 'rejected',
        reason: 'This world does not have what that kind of horror needs.',
      });
    horror = makeHorror(kind, thrRng, () => namer.word(g.style, 2));
    const origin = places.find((p) => p.under) ?? places[places.length - 1];
    // A noun phrase, like every threat origin: it is spliced after "at its root lay" and "it began with".
    threat = horrorThreat(horror, `${origin.name}${plural(origin.what) ? '' : `, ${article(origin.what)} ${origin.what}`}`);
  } else {
    const seeds: ThreatSeed[] = [...(sg && secondary === 'hell' ? sg.threats : []), ...g.threats, ...(sg ? sg.threats : [])];
    const ok = seeds.filter((t) => {
      const c = checkElement(w0, t.names[0], 'narrative', t.needs ?? []);
      if (c.verdict === 'rejected') compat.push(c);
      return c.verdict !== 'rejected';
    });
    const t = ok.length ? thrRng.pick(ok.slice(0, secondary === 'hell' ? 1 : ok.length)) : seeds[0];
    threat = {
      kind: t.kind,
      name: namer.from(thrRng.pick(t.names), g.style).replace(/ \d+$/, ''),
      origin: thrRng.pick(t.origin),
      wants: t.wants,
      abilities: t.abilities,
      weaknesses: t.weaknesses,
      initial: t.initial,
      misunderstood: t.misunderstood,
      hidden: t.hidden,
      stages: t.stages,
      revelation: t.revelation,
      enemies: t.enemies,
    };
  }

  // Weapons the world can have (gameplay).
  for (const wpn of WEAPON_NEEDS) {
    const c = checkElement(w0, wpn.family, 'gameplay', wpn.needs);
    if (c.verdict !== 'ok') compat.push(c);
  }

  // Magic, where the world has it.
  const magicOpts: MagicRules[] = [...(g.magic ?? []), ...(sg?.magic ?? [])];
  const magic = magicOpts.length && (primary === 'fantasy' || primary === 'ancient' || secondary === 'fantasy') ? rng.fork('magic').pick(magicOpts) : null;

  // History before day 1.
  const hRng = rng.fork('history');
  const history: HistoryEvent[] = [];
  const ev = (at: number, title: string, text: string, pl: string[] = [], fa: string[] = []) =>
    history.push({ id: `his${history.length}`, at: Math.round(at), title, text, places: pl, factions: fa });
  ev(yearsBefore(hRng.int(80, 400)), `${cap(regions[0].name)} settled`, `The first people to settle ${regions[0].name} lived by ${terrain.water}.`);
  const notable = [...places].sort((a, b) => a.id.localeCompare(b.id)).slice(0, Math.min(4, places.length));
  notable.forEach((p) => ev(yearsBefore(hRng.int(2, 60)), cap(p.name), p.history, [p.id]));
  // A faction born of the outbreak is dated by its stage, not years before it; when what it did happens only after
  // day 1 its early sentence stands in (STORY: no "founded years ago" next to "in a week").
  factions.forEach((f, k) => {
    const yrs = hRng.range(0.5, 15);
    const fm = outbreak ? chosen[k].formed : undefined;
    if (!fm || !outbreak) return ev(yearsBefore(yrs), cap(f.name), sentences(`${f.name} began as ${f.origin.replace(/\.$/, '')}. ${f.history}`), [], [f.id]);
    const ob = outbreak;
    const day = (id: string) => ob.stages.find((x) => x.id === id)?.day ?? 0;
    if (day(fm.told ?? fm.stage) >= ob.startDay) f.history = fm.early;
    if (day(fm.stage) >= ob.startDay) return;
    const at = -(ob.startDay - day(fm.stage)) * MINUTES_PER_DAY + (6 + Math.floor((yrs % 1) * 14)) * 60;
    ev(at, cap(f.name), sentences(`${f.name} began as ${f.origin.replace(/\.$/, '')}. ${f.history}`), [], [f.id]);
  });
  if (outbreak) {
    const first = places.find((p) => /hospital|lab|clinic/.test(p.kind)) ?? places[0];
    for (const st of outbreak.stages)
      if (st.day < outbreak.startDay)
        ev(-(outbreak.startDay - st.day) * MINUTES_PER_DAY + hRng.int(6, 20) * 60, st.name, st.text, st.id === 'incident' ? [first.id] : []);
    if (outbreak.startDay === 0)
      ev(-hRng.int(2, 10) * 60, 'The first case', `The first case is brought in at ${first.name}: ${outbreak.symptoms[0]}, then ${outbreak.symptoms[1]}.`, [
        first.id,
      ]);
  } else {
    ev(-hRng.int(3, 40) * MINUTES_PER_DAY, 'The first sign', `It started small, with ${threat.initial}; at its root lay ${threat.origin.replace(/\.$/, '')}.`);
  }
  history.sort((a, b) => a.at - b.at);

  const rules = [
    ...g.rules,
    ...tech.notes,
    ...(magic ? [`Magic: ${magic.how}; it costs ${magic.cost}; ${magic.limits}.`] : []),
    ...(horror ? [PERCEPTION_RULE[horror.perception]] : []),
    ...(outbreak
      ? [
          `It spreads by ${outbreak.transmission}, and it takes ${outbreak.incubation} to turn someone.`,
          `${cap(outbreak.behavior.replace(/\.$/, ''))}. What stops them: ${outbreak.weaknesses.join(', ')}.`,
          `${cap(outbreak.mutation.replace(/\.$/, ''))}; changes take days or weeks, never hours.`,
          outbreak.memory,
          `Cure: ${outbreak.cureNote}.`,
        ]
      : threat.abilities.map((a) => `${cap(threat.name)} ${a.can}, but ${a.limit}.`)),
    ...(bridge ? [bridge.text] : []),
  ];

  const calendar = makeCalendar(era.calendar, g.style, rng.fork('calendar'), namer);
  const visual = [...g.identity.visual, ...(sg ? sg.identity.visual.slice(0, 2) : [])];
  const audio = [...g.identity.audio, ...(sg ? sg.identity.audio.slice(0, 2) : [])];
  const summary = `${cap(regions.map((r) => r.name).join(', '))}: ${terrain.terrain}, in ${era.name}. ${bridge ? `${bridge.text} ` : ''}The threat is ${threat.name}, rooted in ${threat.origin.replace(/\.$/, '')}.`;

  return {
    seed: s.seed,
    primary,
    secondary,
    bridge,
    random,
    era: { id: era.id, name: era.name },
    tech,
    magic,
    geography: { region: regions[0].name, terrain: terrain.terrain, climate: terrain.climate, water: terrain.water, features: terrain.features },
    ecology,
    factions,
    places,
    history,
    rules,
    threat,
    outbreak,
    horror,
    identity: { visual, audio },
    calendar,
    compat,
    summary,
  };
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
/** Every sentence starts with a capital ("the Ash Vault took…" → "The Ash Vault took…"); ends with a stop. */
const sentences = (t: string) => {
  const x = t.trim().replace(/(^|[.!?]\s+)([a-z])/g, (_m, a: string, c: string) => a + c.toUpperCase());
  return /[.!?]["”’']?$/.test(x) ? x : `${x}.`;
};
/** A place kind said with its article: "a sealed vault", "an old mine"; plural kinds ("catacombs") take none. */
const plural = (what: string) => /[^s]s$/.test(what.split(' and ')[0].trim());
const article = (what: string) => (/^[aeiou]/i.test(what) ? 'an' : 'a');

/** The regions of a world in travel order. */
export function regionsOf(w: World): string[] {
  return [...new Set(w.places.map((p) => p.region))];
}

/** Distance between two places, in kilometres. */
export function distanceKm(w: World, a: string, b: string): number {
  const p = w.places.find((x) => x.id === a);
  const q = w.places.find((x) => x.id === b);
  if (!p || !q) return 0;
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** Minutes it takes to travel a distance in a world (on foot, by horse, by car, by shuttle). */
export function travelMinutes(w: World, km: number): number {
  const speed = w.tech.level === 'far-future' ? 300 : w.tech.level === 'modern' || w.tech.level === 'near-future' ? 40 : w.tech.level === 'steam' ? 15 : 5;
  return Math.ceil((km / speed) * 60);
}
