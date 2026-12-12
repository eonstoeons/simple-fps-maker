/**
 * VARY (owner, 2026-12-11: "genuine infinite procedural music variation using the same underlying system"): in the
 * Music window, New tune with the same mood and style makes a different piece each time (its sections and chords
 * change, not only its name), the tune heard is the tune kept, and it keeps its sound through a save and reopen.
 */
import { expect, test } from "@playwright/test";
import { collectErrors } from "./helpers";

test.setTimeout(180_000);

test("New tune: the same mood and style, a different piece each time, kept as heard", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto("/");
  await expect(page.getByTestId("home")).toBeVisible();
  await page.evaluate(async () => {
    localStorage.removeItem("sfm.music.recent");
    await window.sfm.newProject("Variety", "starter-room");
  });
  await expect(page.getByTestId("editor")).toBeVisible();
  await page.getByTestId("prop-music-browse").click();
  await page
    .getByTestId("music-tabs")
    .getByRole("radio", { name: "Make your own" })
    .click();
  await page.getByTestId("music-mood").selectOption("dread");
  await page.getByTestId("music-genre").selectOption("industrial");
  const notes: string[] = [];
  for (let i = 0; i < 6; i++) {
    await page.getByTestId("music-new").click();
    await expect(page.getByTestId("music-note")).toContainText(
      "A new tune: sections",
    );
    notes.push((await page.getByTestId("music-note").textContent()) ?? "");
  }
  console.log(notes.join("\n"));
  // Six presses, six different pieces (sections and chords together), all of them remembered for the next press.
  expect(new Set(notes).size).toBe(6);
  expect(
    new Set(notes.map((n) => n.match(/sections ([A-C-]+)/)?.[1])).size,
  ).toBeGreaterThanOrEqual(2);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("sfm.music.recent") ?? "[]").length,
    ),
  ).toBe(6);
  // Use it on the map: the recipe kept is the one heard, with the variety on.
  await page.getByTestId("music-maker-use").click();
  await expect(page.getByTestId("music-maker-use")).toContainText(
    "On this map",
  );
  const kept = await page.evaluate(() => {
    const id = window.sfm.getLevel()!.environment.music;
    return (
      window.sfm.getProject()!.assets.find((x) => x.id === id)?.recipe ?? null
    );
  });
  expect(kept).toMatchObject({ mood: "dread", genre: "industrial", vary: 1 });
  // Saved and opened again: the same recipe, so the same music.
  await page.getByTestId("music-done").click();
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const id = await page.evaluate(() => window.sfm.getProject()!.id);
  await page.reload();
  await expect(
    page.getByTestId("editor").or(page.getByTestId("home")).first(),
  ).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async (pid) => window.sfm.openProject(pid), id);
  await expect(page.getByTestId("editor")).toBeVisible();
  const back = await page.evaluate(() => {
    const lid = window.sfm.getLevel()!.environment.music;
    return (
      window.sfm.getProject()!.assets.find((x) => x.id === lid)?.recipe ?? null
    );
  });
  expect(back).toEqual(kept);
  expect(errors).toEqual([]);
});
