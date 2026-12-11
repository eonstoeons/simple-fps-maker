/**
 * THEMEV (owner, 2026-12-11: "on scifi maps more variation like aliens and just more character variation in general
 * relevant to the themes"): a sci-fi map is led by aliens, every theme's maps mix more kinds of enemy, and every enemy
 * still comes from its theme's own roster.
 */
import { describe, expect, it } from "vitest";
import { leadFirst, themeKit, type Foe } from "./catalog";
import { generateMap } from "./index";
import { THEMES } from "./themes";

const foe = (id: string, group?: Foe["group"]): Foe => ({
  type: `enemy_${id}`,
  id,
  health: 50,
  damage: 5,
  height: 7,
  ranged: false,
  flies: false,
  tier: "common",
  group,
});

describe("leadFirst", () => {
  it("puts a lead creature first, then about two of every three kinds, keeping each side in order", () => {
    const list = [
      foe("r1", "robots"),
      foe("m1", "mutants"),
      foe("a1", "aliens"),
      foe("r2", "robots"),
      foe("a2", "aliens"),
      foe("a3", "aliens"),
      foe("a4", "aliens"),
    ];
    expect(leadFirst(list, ["aliens"]).map((f) => f.id)).toEqual([
      "a1",
      "r1",
      "a2",
      "a3",
      "m1",
      "a4",
      "r2",
    ]);
  });
  it("changes nothing with no lead, no lead creature, or nothing else", () => {
    const list = [foe("r1", "robots"), foe("m1", "mutants")];
    expect(leadFirst(list, undefined)).toEqual(list);
    expect(leadFirst(list, ["aliens"])).toEqual(list);
    const all = [foe("a1", "aliens"), foe("a2", "aliens")];
    expect(leadFirst(all, ["aliens"])).toEqual(all);
  });
  it("the game’s own alien counts as an alien", () => {
    const kit = themeKit(THEMES.find((t) => t.id === "scifi")!);
    expect(kit.foes.find((f) => f.id === "alien")?.group).toBe("aliens");
    expect(
      kit.foes.filter((f) => f.group === "aliens").length,
    ).toBeGreaterThanOrEqual(10);
  });
});

/** The non-boss enemies of a generated map, by kind. */
function roster(theme: string, code: string) {
  const r = generateMap({ theme, code, size: "medium" });
  const things = r.level.floors
    .flatMap((f) => f.things)
    .filter((x) => x.type.startsWith("enemy_") && !x.props.boss);
  const by = new Map<string, number>();
  for (const x of things) by.set(x.type, (by.get(x.type) ?? 0) + 1);
  return { things, by };
}

describe("theme variety", () => {
  it("sci-fi maps are led by aliens, with robots and mutants among them", () => {
    let aliens = 0;
    let all = 0;
    let others = 0;
    for (let i = 0; i < 8; i++) {
      const { things, by } = roster("scifi", `THEMEV-SCI-${i}`);
      const alienKinds = [...by.keys()].filter((t) =>
        t.startsWith("enemy_alien"),
      );
      // Every sci-fi map has aliens, and more than one kind of them.
      expect(
        alienKinds.length,
        `map ${i}: ${[...by.keys()].join(" ")}`,
      ).toBeGreaterThanOrEqual(2);
      aliens += things.filter((x) => x.type.startsWith("enemy_alien")).length;
      all += things.length;
      others += [...by.keys()].filter(
        (t) => !t.startsWith("enemy_alien"),
      ).length;
    }
    // Most of the enemies are aliens (about a third were before), and the station's robots and mutants still turn up.
    expect(aliens / all).toBeGreaterThan(0.6);
    expect(others).toBeGreaterThan(0);
  }, 120_000);

  it("every theme mixes more kinds, no one kind swamps a map, and every enemy is the theme’s own", () => {
    for (const t of THEMES) {
      const kit = themeKit(t);
      const own = new Set([...kit.foes, ...kit.bosses].map((f) => f.type));
      let kinds = 0;
      let top = 0;
      const n = 4;
      for (let i = 0; i < n; i++) {
        const { things, by } = roster(t.id, `THEMEV-${t.id}-${i}`);
        for (const x of things)
          expect(own.has(x.type), `${t.id}: ${x.type} is not the theme's`).toBe(
            true,
          );
        kinds += by.size;
        top += things.length ? Math.max(...by.values()) / things.length : 0;
      }
      // About four kinds a map and the commonest nearly half of them before; about six and under a third now.
      expect(kinds / n, t.id).toBeGreaterThanOrEqual(5);
      expect(top / n, t.id).toBeLessThan(0.42);
    }
  }, 300_000);

  it("the same code still makes the same map", () => {
    const a = roster("scifi", "THEMEV-SAME");
    const b = roster("scifi", "THEMEV-SAME");
    expect(a.things.map((x) => `${x.type}@${x.x},${x.y}`)).toEqual(
      b.things.map((x) => `${x.type}@${x.x},${x.y}`),
    );
  }, 60_000);
});
