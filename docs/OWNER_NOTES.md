# Owner's working notes (given with the master spec, 2026-12-05)

These came with the first master spec (now `docs/spec-history/MASTER_SPEC_v1.md`) and still govern how the work is run:

1. Use a dedicated project folder. Don't mix this with Kodara or VILE BULLET.
   → This project lives only in `Documents\SIMPLE-FPS-MAKER`. No code, art or sound is
   taken from Kodara, VILE BULLET, NIGHT SHIFT or RAYOFDOOM.
2. Build Phase 1 first. The owner reviews the actual working interface before
   authorizing the next major phase.
   → Each phase ends with a report and a stop. The next phase starts only on the owner's word.
3. Keep the master prompt as the master specification. Update `PROGRESS.md` rather than
   repeatedly rewriting the project plan.
4. The four export targets are requirements, but native exports need platform build
   environments. Build and test the HTML exporter first, then establish the desktop
   packaging pipeline.

**Biggest priority:** make the map editor and the game runtime work together beautifully.
If those two pieces are solid, everything else becomes much easier to add.

## Update 2026-12-05 (second message)

The owner sent two expanded specifications (v2 and v3) in one message, plus one request
in their own words: **"also add option for rain on and off"**.

- v3 is saved as `docs/MASTER_SPEC.md` and is the master. v2 and v1 are in `docs/spec-history/`.
  Where v2 and v3 disagree (v2 defers campaigns, story tools and mobile; v3 puts them in
  Alpha and adds Android APK and AI editing), v3 is followed. The owner can overrule this.
- Rain: a per-map Rain on/off switch for the creator, shown in the editor and in the game,
  and a Rain on/off option for the player in the game's pause menu.
- The "existing abandoned hospital demo" the specs mention was looked for. The only one
  found is `Downloads\Abandoned_Hospital.rod`, a RAYOFDOOM project ("RAYOFDOOM DEMO")
  that uses RAYOFDOOM's built-in textures. The v1 spec forbids copying RAYOFDOOM art, so
  that file is left untouched and nothing from it is used. The hospital textures and the
  hospital room in this project's own templates are kept.
