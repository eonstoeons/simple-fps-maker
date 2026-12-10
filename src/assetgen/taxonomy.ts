/**
 * The Asset Studio's category library (A to Q) and what each kind of asset becomes in a project.
 *
 * Every item says how it can be made here, best first:
 *  - built-in generators that run on this computer with no service ('material', 'sky', 'effect', 'decal', 'hud', 'sign',
 *    'prop'), each of which really draws the asset;
 *  - 'model': rendered from a 3D model the user imports;
 *  - 'studio': drawn by hand in the Animation studio;
 *  - 'provider': an image-generation service the user has set up (none is set up by default).
 * Items no built-in generator can draw say so; the studio never pretends to draw them.
 *
 * Custom categories (Q) are the user's own: kept on this computer (customCategories), never in the source.
 */

/** What an item becomes in the project's library. */
export type OutputKind = 'texture' | 'sky' | 'sprite' | 'enemy' | 'weapon' | 'hud';

/** How an item can be made. */
export type Route = 'material' | 'sky' | 'effect' | 'decal' | 'hud' | 'sign' | 'prop' | 'character' | 'model' | 'studio' | 'provider';

/** Routes that run on this computer with no service. */
export const BUILT_IN_ROUTES: readonly Route[] = ['material', 'sky', 'effect', 'decal', 'hud', 'sign', 'prop', 'character'];

export const ROUTE_NAMES: Record<Route, string> = {
  material: 'Built-in texture generator',
  sky: 'Built-in sky generator',
  effect: 'Built-in effect generator',
  decal: 'Built-in decal generator',
  hud: 'Built-in HUD generator',
  sign: 'Built-in sign generator',
  prop: 'Built-in prop generator',
  character: 'Built-in character drawer',
  model: 'From an imported 3D model',
  studio: 'Drawn in the Animation studio',
  provider: 'Image provider (set up by you)',
};

export interface AssetItem {
  /** Stable id: 'category/item' ('E/floor-tiles'). */
  id: string;
  name: string;
  category: string;
  output: OutputKind;
  /** How it can be made, best first. */
  routes: Route[];
  /** Words that point at it (lower case). */
  keywords: string[];
  /** Textures: which library list it goes in. */
  surface?: 'wall' | 'floor' | 'ceiling';
  /** Built-in generator hints (a material id for 'material', an effect id for 'effect'…). */
  hint?: string;
}

export interface AssetCategory {
  id: string;
  letter: string;
  name: string;
  items: AssetItem[];
  /** A user's own category (Q). */
  custom?: boolean;
}

type Row = [id: string, name: string, extra?: string];

/** One category: rows of [id, name, "output routes… #hint @surface +keyword +keyword"]. */
function cat(letter: string, name: string, base: string, rows: Row[]): AssetCategory {
  const items = rows.map(([id, itemName, extra = '']): AssetItem => {
    const words = `${base} ${extra}`.trim().split(/\s+/);
    let output: OutputKind = 'sprite';
    const routes: Route[] = [];
    const keywords = new Set<string>();
    let hint: string | undefined;
    let surface: AssetItem['surface'];
    for (const w of words) {
      if (w.startsWith('=')) output = w.slice(1) as OutputKind;
      else if (w.startsWith('#')) hint = w.slice(1);
      else if (w.startsWith('@')) surface = w.slice(1) as AssetItem['surface'];
      else if (w.startsWith('+')) keywords.add(w.slice(1).replace(/_/g, ' '));
      else if (w.startsWith('-')) {
        const r = routes.indexOf(w.slice(1) as Route);
        if (r >= 0) routes.splice(r, 1);
      } else if (w && !routes.includes(w as Route)) routes.push(w as Route);
    }
    for (const k of itemName.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').split(/\s+/)) if (k.length > 2 && !STOP.has(k)) keywords.add(k);
    keywords.add(itemName.toLowerCase().replace(/\.$/, ''));
    // Routes listed in the row win over the category's: the row's own come first.
    const own = extra.split(/\s+/).filter((w) => /^[a-z]/.test(w)) as Route[];
    const ordered = [...own.filter((r) => routes.includes(r)), ...routes.filter((r) => !own.includes(r))];
    if (!ordered.includes('provider')) ordered.push('provider');
    return { id: `${letter}/${id}`, name: itemName, category: letter, output, routes: ordered, keywords: [...keywords], ...(hint ? { hint } : {}), ...(surface ? { surface } : {}) };
  });
  return { id: letter, letter, name, items };
}

/** Words too general to name one item (a group word like "weapons" or "textures" is read as a group instead). */
const STOP = new Set([
  'and', 'the', 'for', 'with', 'other', 'standard', 'individual', 'multiple', 'variations', 'weapons', 'weapon', 'enemies', 'items', 'objects',
  'effects', 'assets', 'graphics', 'surfaces', 'textures', 'animations', 'characters', 'creatures', 'environmental', 'environment', 'decorations',
  'interactive', 'supporting', 'military', 'units', 'pickups', 'icons', 'frames', 'indicators', 'backgrounds', 'interfaces', 'related', 'equipment',
  'medical', 'industrial', 'temporary', 'mission', 'special', 'first-person', 'directional', 'light', 'signs', 'labels', 'layers',
]);

export const CATEGORIES: readonly AssetCategory[] = [
  // Characters (owner, 2026-12-10): drawn by the built-in character drawer (charstudio/), from every side and animated.
  cat('A', 'Characters and Enemies', '=enemy character model studio', [
    ['player', 'Player characters', '=sprite +hero +heroine +protagonist +player_character +playable_character'],
    ['human', 'Human enemies', '+cultist +guard +thug +raider'],
    ['soldier', 'Soldiers and military units', '+trooper +marine'],
    ['zombie', 'Zombies and undead', '+ghoul +undead'],
    ['demon', 'Demons and supernatural creatures', '+imp +ghost +spirit'],
    ['alien', 'Aliens and extraterrestrials', '+xeno'],
    ['mutant', 'Mutants and experimental creatures', '+creature +monster +abomination +specimen +mutated +mutation'],
    ['robot', 'Robots and androids', '+mech +drone +cyborg'],
    ['animal', 'Animals and hostile wildlife', '+wolf +dog +spider +rat +insect +bug +bat +snake +bird +cat +bear +crawler +beast'],
    ['boss', 'Bosses and minibosses', '+miniboss'],
    ['npc', 'NPCs and civilians', '=sprite +npc +scientist +survivor +civilian +man +woman +person +people +human +character +guy +lady +girl +boy +child +kid +villager +citizen +worker +doctor +nurse +friendly +neutral +bystander +townsperson'],
    ['merchant', 'Merchants and traders', '=sprite +shopkeeper +vendor +trader +seller +quartermaster'],
    ['companion', 'Companions and allies', '=sprite +ally +sidekick +follower +partner +teammate +squadmate'],
    ['fantasy', 'Fantasy characters and creatures', '+wizard +witch +knight +elf +dwarf +goblin +orc +troll +dragon +vampire +werewolf +necromancer +sorcerer +warlock +ogre'],
    ['skeleton', 'Skeletons and corpses', '=sprite decal +corpse +body +remains'],
    ['portrait', 'Character portraits', '=hud +face +headshot -character'],
    ['hands', 'First-person body and hands', '=weapon studio +hands +arms -character'],
  ]),
  cat('B', 'Character Animations', '=enemy model studio', [
    ['idle', 'Idle'],
    ['walk', 'Walking', '+walk'],
    ['run', 'Running', '+run'],
    ['attack', 'Attacking', '+attack'],
    ['melee', 'Melee attacks', '+melee'],
    ['ranged', 'Ranged attacks', '+shoot +shooting'],
    ['reload', 'Reloading', '+reload'],
    ['hurt', 'Taking damage', '+hit +flinch'],
    ['death', 'Death', '+die +dying'],
    ['deaths', 'Multiple death variations'],
    ['pain', 'Pain reactions', '+pain'],
    ['turn', 'Directional turning', '+directions +rotations'],
    ['climb', 'Climbing', '+climb'],
    ['crouch', 'Crouching', '+crouch'],
    ['special', 'Special abilities', '+ability +spell'],
    ['interact', 'Environmental interactions', '+interaction'],
  ]),
  cat('C', 'Weapons', '=weapon model studio', [
    ['melee', 'Knives and melee weapons', '+knife +machete +axe +sword +bat +crowbar +club'],
    ['pistol', 'Pistols', '+handgun +sidearm'],
    ['revolver', 'Revolvers', '+magnum'],
    ['smg', 'Submachine guns', '+smg +uzi'],
    ['shotgun', 'Shotguns', '+boomstick'],
    ['rifle', 'Assault rifles', '+ar +carbine'],
    ['battle-rifle', 'Battle rifles'],
    ['sniper', 'Sniper rifles', '+scope +marksman'],
    ['mg', 'Machine guns', '+lmg'],
    ['minigun', 'Miniguns', '+gatling +chaingun'],
    ['rocket', 'Rocket launchers', '+bazooka +rpg'],
    ['grenade-launcher', 'Grenade launchers'],
    ['energy', 'Energy weapons', '+laser +plasma +blaster +railgun'],
    ['experimental', 'Experimental weapons', '+prototype'],
    ['explosive', 'Explosives', '=sprite +grenade +dynamite +mine +c4'],
    ['turret', 'Turrets', '=enemy'],
    ['viewmodel', 'First-person weapon viewmodels', '+viewmodel +first-person'],
    ['icon', 'Weapon icons', '=hud hud'],
    ['frames', 'Weapon animation frames'],
    ['muzzle', 'Muzzle flashes', '=sprite effect #muzzle'],
    ['projectile', 'Projectile sprites', '=sprite effect #projectile +bullet +fireball +bolt'],
    ['casing', 'Shell casings', '=sprite effect #casing +brass'],
  ]),
  cat('D', 'Items and Pickups', '=sprite prop', [
    ['health', 'Health packs', '#medkit +health +stimpack +health_pack +health_kit'],
    ['medkit', 'Medkits', '#medkit +first_aid +medical_supplies +med_supplies +first_aid_kit +medical_kit'],
    ['armor', 'Armor', '#armor +vest +helmet'],
    ['ammo-box', 'Ammunition boxes', '#ammo +ammo'],
    ['ammo', 'Individual ammunition', '#ammo +bullets +shells +cells'],
    ['weapon-pickup', 'Weapon pickups', 'model studio'],
    ['key', 'Keys', '#key +key'],
    ['keycard', 'Keycards', '#keycard +card'],
    ['access-card', 'Access cards', '#keycard +pass'],
    ['powerup', 'Power-ups', 'effect #orb +powerup +orb'],
    ['buff', 'Temporary buffs', 'effect #orb'],
    ['collectible', 'Collectibles', '#gem +treasure +coin +gem +jewel +diamond +ruby +emerald +sapphire +crystal +gold_bar +ingot +money +cash'],
    ['quest', 'Quest objects', '+artifact +idol +statuette +totem +relic +scroll'],
    ['objective', 'Mission objectives', '+intel'],
    ['document', 'Documents', 'sign #paper +files +report'],
    ['note', 'Notes', 'sign #paper +letter +diary'],
    ['battery', 'Batteries', '#battery +cell +battery +power_cell'],
    ['tool', 'Tools', '+wrench +toolbox'],
    ['consumable', 'Consumables', '#bottle +food +drink +bottle +potion +elixir +flask +vial +soda +ration'],
    ['loot', 'Loot containers', '#crate +chest'],
  ]),
  cat('E', 'Environment Architecture', '=texture material', [
    ['interior-wall', 'Interior walls', '@wall #panels'],
    ['exterior-wall', 'Exterior walls', '@wall #brick'],
    ['floor-tiles', 'Floor tiles', '@floor #tiles'],
    ['ceiling-tiles', 'Ceiling tiles', '@ceiling #ceiling-tiles'],
    ['wall-panels', 'Wall panels', '@wall #tech-panel'],
    ['concrete', 'Concrete', '@wall #concrete'],
    ['brick', 'Brick', '@wall #brick'],
    ['metal', 'Metal', '@wall #metal-plate'],
    ['wood', 'Wood', '@wall #wood-planks'],
    ['stone', 'Stone', '@wall #stone-blocks'],
    ['industrial', 'Industrial surfaces', '@floor #diamond-plate +industrial +industrial_flooring'],
    ['lab', 'Laboratory interiors', '@wall #hospital-tiles +laboratory'],
    ['military', 'Military installations', '@wall #concrete-panels +bunker'],
    ['tunnel', 'Underground tunnels', '@wall #cave-rock +tunnel +mine'],
    ['sewer', 'Sewers', '@wall #brick +sewer'],
    ['corridor', 'Corridors', '@wall #tech-panel'],
    ['stairs', 'Stairs', '@floor #diamond-plate +steps'],
    ['elevator', 'Elevators', '@wall #metal-plate +lift'],
    ['doorway', 'Doorways', '@wall #metal-plate'],
    ['window', 'Windows', '@wall #glass'],
    ['pillar', 'Pillars', '@wall #concrete +column'],
    ['support', 'Supports', '@wall #metal-plate +beam +girder'],
    ['ramp', 'Ramps', '@floor #concrete'],
    ['platform', 'Platforms', '@floor #grate'],
    ['trim', 'Trims', '@wall #hazard-stripes'],
    ['border', 'Borders', '@wall #hazard-stripes'],
    ['damage', 'Structural damage', '@wall #concrete +damaged +broken +cracked'],
  ]),
  cat('F', 'Environmental Objects', '=sprite prop model studio', [
    ['table', 'Tables', '#table'],
    ['desk', 'Desks', '#table'],
    ['chair', 'Chairs'],
    ['bench', 'Benches', '#bench'],
    ['cabinet', 'Cabinets', '#locker'],
    ['shelf', 'Shelving', '#shelf +shelves'],
    ['locker', 'Lockers', '#locker'],
    ['bed', 'Beds', '#bed'],
    ['hospital', 'Hospital furniture', '#bed +gurney'],
    ['computer', 'Computers', '#terminal'],
    ['monitor', 'Monitors', '#terminal +screen'],
    ['keyboard', 'Keyboards'],
    ['server', 'Servers', '#server +rack'],
    ['control-panel', 'Control panels', '#terminal +console'],
    ['machine', 'Machinery', '#machine +machinery +industrial_machinery'],
    ['pipe', 'Pipes', '#pipe'],
    ['valve', 'Valves', '#pipe'],
    ['generator', 'Generators', '#machine'],
    ['electrical', 'Electrical boxes', '#electrical-box'],
    ['crate', 'Crates', '#crate +box'],
    ['barrel', 'Barrels', '#barrel +drum'],
    ['container', 'Containers', '#crate'],
    ['vending', 'Vending machines', '#vending'],
    ['vehicle', 'Vehicles', '-prop'],
    ['rubble', 'Rubble', 'decal #rubble +debris'],
    ['construction', 'Construction equipment', '#crate'],
    ['lab-equipment', 'Laboratory equipment', '#tank +tank +vat'],
    ['medical', 'Medical equipment', '#bed'],
  ]),
  cat('G', 'Environmental Decorations', '=sprite decal', [
    ['blood', 'Blood splatters', '#blood'],
    ['bullet-hole', 'Bullet holes', '#bullet-hole'],
    ['scorch', 'Scorch marks', '#scorch'],
    ['crack', 'Cracks', '#cracks'],
    ['debris', 'Debris', '#rubble'],
    ['trash', 'Trash', '#trash +litter +garbage'],
    ['glass', 'Broken glass', '#glass'],
    ['graffiti', 'Graffiti', 'sign #graffiti'],
    ['warning', 'Warning signs', 'sign #warning +hazard +danger +biohazard'],
    ['poster', 'Posters', 'sign #poster'],
    ['cable', 'Cables', '#cables'],
    ['wire', 'Wires', '#cables'],
    ['chain', 'Chains', '#chains'],
    ['fence', 'Fences', '#fence'],
    ['plant', 'Plants', 'model studio #plant'],
    ['moss', 'Moss', '#moss'],
    ['vine', 'Vines', '#vines'],
    ['growth', 'Organic growth', '#growth +flesh +tumor +contamination +biological_contamination +infestation'],
    ['bones', 'Bones', '#bones +skull'],
    ['corpse', 'Corpses', 'model studio +body +dead'],
    ['rat', 'Rats', '=enemy model studio'],
    ['cobweb', 'Cobwebs', '#cobweb +spiderweb'],
    ['drip', 'Dripping liquids', 'effect #drip +drip +leak'],
    ['hazard', 'Environmental hazards', 'effect #toxic +acid +radiation'],
  ]),
  cat('H', 'Doors and Interactive Objects', '=texture material @wall', [
    ['door', 'Standard doors', '#door'],
    ['sliding', 'Sliding doors', '#door-tech'],
    ['security', 'Security doors', '#door-tech +security'],
    ['blast', 'Blast doors', '#door-blast +blast'],
    ['wooden', 'Wooden doors', '#door-wood'],
    ['gate', 'Metal gates', '#grate +bars'],
    ['locked', 'Locked doors', '#door-blast'],
    ['keycard-door', 'Keycard doors', '#door-tech'],
    ['elevator', 'Elevators', '#metal-plate'],
    ['ladder', 'Ladders', '=sprite prop'],
    ['switch', 'Switches', '#switch +lever +button'],
    ['lever', 'Levers', '#switch'],
    ['button', 'Buttons', '#switch'],
    ['terminal', 'Terminals', '=sprite prop #terminal +computer'],
    ['camera', 'Security cameras', '=sprite model studio'],
    ['turret', 'Turrets', '=enemy model studio -material'],
    ['breakable', 'Breakable objects', '=sprite prop #crate'],
    ['barrier', 'Destructible barriers', '=sprite prop #barrier'],
    ['machinery', 'Interactive machinery', '=sprite prop #machine'],
  ]),
  cat('I', 'Textures and Materials', '=texture material', [
    ['concrete', 'Concrete', '@wall #concrete'],
    ['asphalt', 'Asphalt', '@floor #asphalt +road'],
    ['brick', 'Brick', '@wall #brick'],
    ['stone', 'Stone', '@wall #stone-blocks'],
    ['marble', 'Marble', '@floor #marble'],
    ['metal', 'Metal', '@wall #metal-plate'],
    ['rust', 'Rust', '@wall #rusted-metal +rusty +rusted'],
    ['steel', 'Steel', '@wall #metal-plate'],
    ['wood', 'Wood', '@floor #wood-planks'],
    ['painted', 'Painted surfaces', '@wall #concrete-panels +paint'],
    ['tiles', 'Tiles', '@floor #tiles'],
    ['carpet', 'Carpet', '@floor #carpet'],
    ['dirt', 'Dirt', '@floor #dirt +soil'],
    ['sand', 'Sand', '@floor #sand +desert'],
    ['grass', 'Grass', '@floor #grass'],
    ['snow', 'Snow', '@floor #snow'],
    ['ice', 'Ice', '@floor #ice'],
    ['water', 'Water', '@floor #water'],
    ['lava', 'Lava', '@floor #lava +magma'],
    ['blood', 'Blood', '@floor #flesh +gore'],
    ['flesh', 'Organic flesh', '@wall #flesh +organic'],
    ['alien', 'Alien surfaces', '@wall #alien-hex +alien'],
    ['fabric', 'Fabric', '@wall #fabric +cloth'],
    ['glass', 'Glass', '@wall #glass'],
    ['plastic', 'Plastic', '@wall #tech-panel'],
    ['leather', 'Leather', '@wall #fabric'],
    ['damaged', 'Damaged surfaces', '@wall #concrete +damaged'],
    ['weathered', 'Weathered surfaces', '@wall #stone-blocks +weathered +old'],
  ]),
  cat('J', 'Nature and Outdoor Assets', '=sprite model studio', [
    ['tree', 'Trees', '+forest'],
    ['bush', 'Bushes', '+shrub'],
    ['grass', 'Grass', '=texture material @floor #grass'],
    ['flower', 'Flowers'],
    ['rock', 'Rocks', 'prop #rock'],
    ['boulder', 'Boulders', 'prop #rock'],
    ['mountain', 'Mountains', '=sky sky #mountains'],
    ['cliff', 'Cliffs', '=texture material @wall #cave-rock'],
    ['water', 'Water surfaces', '=texture material @floor #water'],
    ['puddle', 'Puddles', 'decal #puddle'],
    ['stream', 'Streams', '=texture material @floor #water'],
    ['lake', 'Lakes', '=texture material @floor #water'],
    ['mushroom', 'Mushrooms'],
    ['dead', 'Dead vegetation', '+withered'],
    ['vine', 'Vines', 'decal #vines'],
    ['outdoor-debris', 'Outdoor debris', 'decal #rubble'],
    ['fallen-tree', 'Fallen trees', 'prop #log'],
    ['skybox', 'Skyboxes', '=sky sky #day'],
    ['clouds', 'Clouds', '=sky sky #clouds'],
    ['terrain', 'Terrain textures', '=texture material @floor #dirt'],
  ]),
  cat('K', 'Visual Effects', '=sprite effect', [
    ['fire', 'Fire', '#fire +flames +burning'],
    ['smoke', 'Smoke', '#smoke'],
    ['explosion', 'Explosions', '#explosion +blast'],
    ['sparks', 'Sparks', '#sparks'],
    ['electricity', 'Electricity', '#electric +electric +arc'],
    ['lightning', 'Lightning', '#lightning'],
    ['muzzle', 'Muzzle flashes', '#muzzle'],
    ['blood', 'Blood effects', '#blood-spray'],
    ['gore', 'Gore effects', '#gore'],
    ['poison', 'Poison clouds', '#poison'],
    ['gas', 'Toxic gas', '#poison +toxic'],
    ['beam', 'Energy beams', '#beam +laser'],
    ['magic', 'Magic effects', '#magic +spell +arcane'],
    ['portal', 'Portals', '#portal +teleporter +rift'],
    ['impact', 'Impacts', '#impact +hit'],
    ['trail', 'Bullet trails', '#trail +tracer'],
    ['splash', 'Water splashes', '#splash'],
    ['dust', 'Dust', '#dust'],
    ['fog', 'Fog', '#fog +mist'],
    ['steam', 'Steam', '#steam +vapor'],
    ['glow', 'Glowing effects', '#glow +light'],
    ['overlay', 'Screen overlays', '=hud hud #vignette +vignette'],
  ]),
  cat('L', 'UI and HUD', '=hud hud', [
    ['health-bar', 'Health bars', '#bar'],
    ['armor', 'Armor indicators', '#bar'],
    ['ammo', 'Ammunition counters', '#counter'],
    ['weapon-icon', 'Weapon icons', 'model studio'],
    ['crosshair', 'Crosshairs', '#crosshair'],
    ['reticle', 'Reticles', '#reticle +red_dot +holographic'],
    ['inventory', 'Inventory icons', 'prop'],
    ['menu-bg', 'Menu backgrounds', 'material #panel-bg +title_screen'],
    ['button', 'Buttons', '#button'],
    ['slider', 'Sliders', '#slider'],
    ['panel', 'Panels', '#panel'],
    ['dialogue', 'Dialogue boxes', '#panel'],
    ['marker', 'Mission markers', '#marker +waypoint'],
    ['objective', 'Objective indicators', '#marker'],
    ['damage', 'Damage indicators', '#damage-arc'],
    ['loading', 'Loading screens', 'material #panel-bg'],
    ['pause', 'Pause menus', '#panel'],
    ['settings', 'Settings icons', '#gear +gear'],
    ['font', 'Fonts and lettering', 'sign #lettering +font +letters'],
    ['decoration', 'HUD decorations', '#frame'],
  ]),
  cat('M', 'World Graphics and Signage', '=sprite sign', [
    ['room-number', 'Room numbers', '#room-number'],
    ['facility', 'Facility signs', '#facility'],
    ['direction', 'Directional signs', '#arrow +arrow +exit'],
    ['warning', 'Warning labels', '#warning +danger +caution +biohazard +radiation'],
    ['military', 'Military markings', '#stencil +stencil'],
    ['logo', 'Company logos', '#logo +corporation'],
    ['brand', 'Fictional branding', '#logo +brand'],
    ['label', 'Control labels', '#label'],
    ['screen', 'Computer screens', '#screen +display'],
    ['terminal', 'Terminal interfaces', '#screen'],
    ['map', 'Maps', '#map +blueprint'],
    ['poster', 'Posters', '#poster +propaganda'],
    ['graffiti', 'Graffiti', '#graffiti'],
    ['readable', 'Readable labels', '#label'],
    ['story', 'Environmental storytelling graphics', '#graffiti +message +writing'],
  ]),
  cat('N', 'Vehicles and Machinery', '=sprite model studio', [
    ['car', 'Cars'],
    ['truck', 'Trucks'],
    ['military', 'Military vehicles', '+humvee +apc'],
    ['tank', 'Tanks'],
    ['aircraft', 'Aircraft', '+plane +jet'],
    ['helicopter', 'Helicopters', '+chopper'],
    ['boat', 'Boats'],
    ['drone', 'Drones', '=enemy'],
    ['robot', 'Robots', '=enemy'],
    ['industrial', 'Industrial machinery', 'prop #machine'],
    ['generator', 'Generators', 'prop #machine'],
    ['conveyor', 'Conveyors', '=texture material @floor #conveyor'],
    ['arm', 'Mechanical arms'],
    ['engine', 'Engines', 'prop #machine'],
    ['wreck', 'Wreckage', 'decal #rubble +wreck'],
    ['interior', 'Vehicle interiors', '=texture material @wall #metal-plate +cockpit'],
  ]),
  cat('O', 'Sky, Lighting and Backgrounds', '=sky sky', [
    ['skybox', 'Skyboxes', '#day +sky'],
    ['clouds', 'Cloud layers', '#clouds'],
    ['night', 'Night skies', '#night'],
    ['sunset', 'Sunsets', '#sunset +dusk'],
    ['sunrise', 'Sunrises', '#sunrise +dawn'],
    ['space', 'Space backgrounds', '#space'],
    ['stars', 'Stars', '#night +starry'],
    ['nebula', 'Nebulas', '#nebula +galaxy'],
    ['fog', 'Fog layers', '#fog'],
    ['horizon', 'Horizon backgrounds', '#mountains'],
    ['light', 'Light fixtures', '=sprite prop -sky #lamp +lamp +lantern +candle +candelabra +chandelier'],
    ['glow-panel', 'Glowing panels', '=texture material -sky @ceiling #light-panel'],
    ['neon', 'Neon signs', '=sprite sign -sky #neon'],
    ['window-bg', 'Window backgrounds', '#city'],
    ['scenery', 'Distant scenery', '#mountains +city +skyline'],
  ]),
  cat('P', 'Audio-Related Graphics', '=hud hud', [
    ['source', 'Sound source indicators', '#speaker'],
    ['radio', 'Radio icons', '#radio'],
    ['speaker', 'Speaker icons', '#speaker'],
    ['wave', 'Audio waveform graphics', '#wave +waveform'],
    ['player-ui', 'Music player UI', '#panel'],
    ['voice', 'Voice communication portraits', 'studio provider #frame'],
    ['transmission', 'Radio transmission overlays', '#static +static'],
  ]),
  // The general-purpose fallback (owner, 2026-12-10): words that name nothing above still make a request, with the words
  // as the description. No built-in generator draws it; an image provider, a 3D model or the Animation studio can.
  cat('X', 'Anything else', '=sprite model studio', [['general', 'Anything you describe', '']]),
];

/** The general-purpose item a reading falls back to when its words name nothing in the library. */
export const GENERAL_ITEM_ID = 'X/general';

/** Every built-in item, flattened. */
export const ALL_ITEMS: readonly AssetItem[] = CATEGORIES.flatMap((c) => c.items);

export function itemById(id: string, custom: readonly AssetCategory[] = []): AssetItem | undefined {
  return ALL_ITEMS.find((i) => i.id === id) ?? custom.flatMap((c) => c.items).find((i) => i.id === id);
}

/** Items matching a search ("rust", "door", "hud"): name, keyword or category name; best first. */
export function searchItems(query: string, custom: readonly AssetCategory[] = []): AssetItem[] {
  const q = query.trim().toLowerCase();
  const cats = [...CATEGORIES, ...custom];
  const all = cats.flatMap((c) => c.items);
  if (!q) return all;
  const words = q.split(/\s+/);
  const scored: [AssetItem, number][] = [];
  for (const it of all) {
    const catName = cats.find((c) => c.id === it.category)?.name.toLowerCase() ?? '';
    let score = 0;
    for (const w of words) {
      if (it.name.toLowerCase().includes(w)) score += 3;
      else if (it.keywords.some((k) => k.includes(w) || (w.length > 3 && w.includes(k)))) score += 2;
      else if (catName.includes(w)) score += 1;
      else {
        score = 0;
        break;
      }
    }
    if (score) scored.push([it, score]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([it]) => it);
}

/** Whether this computer can make the item with no service ('model' and 'studio' need the user's own work). */
export function builtInRoute(item: AssetItem): Route | null {
  return item.routes.find((r) => BUILT_IN_ROUTES.includes(r)) ?? null;
}

// ---------------------------------------------------------------- Q: the user's own categories

const CUSTOM_KEY = 'sfm.assetgen.custom';

/** A user's own category, as it is kept. */
export interface CustomCategoryRaw {
  name: string;
  items: { name: string; output?: OutputKind; routes?: Route[]; keywords?: string[]; surface?: 'wall' | 'floor' | 'ceiling'; hint?: string }[];
}

const OUTPUTS: readonly OutputKind[] = ['texture', 'sky', 'sprite', 'enemy', 'weapon', 'hud'];
const ROUTES: readonly Route[] = ['material', 'sky', 'effect', 'decal', 'hud', 'sign', 'prop', 'model', 'studio', 'provider'];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30) || 'item';

/** Turn kept custom categories into categories (ids 'Q1/…', 'Q2/…'); anything malformed is left out. */
export function customCategories(raw: unknown): AssetCategory[] {
  if (!Array.isArray(raw)) return [];
  const out: AssetCategory[] = [];
  for (const c of raw.slice(0, 50)) {
    if (!c || typeof c !== 'object' || typeof (c as CustomCategoryRaw).name !== 'string' || !(c as CustomCategoryRaw).name.trim()) continue;
    const r = c as CustomCategoryRaw;
    const letter = `Q${out.length + 1}`;
    const seen = new Set<string>();
    const items: AssetItem[] = [];
    for (const i of Array.isArray(r.items) ? r.items.slice(0, 200) : []) {
      if (!i || typeof i.name !== 'string' || !i.name.trim()) continue;
      let id = slug(i.name);
      while (seen.has(id)) id += '-2';
      seen.add(id);
      const output = OUTPUTS.includes(i.output as OutputKind) ? (i.output as OutputKind) : 'sprite';
      const routes = (Array.isArray(i.routes) ? i.routes.filter((x) => ROUTES.includes(x)) : []) as Route[];
      if (!routes.includes('provider')) routes.push('provider');
      const keywords = [i.name.toLowerCase(), ...(Array.isArray(i.keywords) ? i.keywords.filter((k) => typeof k === 'string').map((k) => k.toLowerCase()) : [])];
      items.push({
        id: `${letter}/${id}`,
        name: i.name.trim().slice(0, 60),
        category: letter,
        output,
        routes: output === 'texture' && !routes.includes('material') ? ['material', ...routes] : routes,
        keywords,
        ...(i.surface === 'wall' || i.surface === 'floor' || i.surface === 'ceiling' ? { surface: i.surface } : {}),
        ...(typeof i.hint === 'string' ? { hint: i.hint } : {}),
      });
    }
    out.push({ id: letter, letter, name: r.name.trim().slice(0, 60), items, custom: true });
  }
  return out;
}

export function loadCustomCategories(storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): AssetCategory[] {
  try {
    return customCategories(JSON.parse(storage?.getItem(CUSTOM_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export function saveCustomCategories(raw: CustomCategoryRaw[], storage: Pick<Storage, 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): void {
  storage?.setItem(CUSTOM_KEY, JSON.stringify(raw));
}
