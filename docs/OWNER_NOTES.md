# Owner's working notes (given with the master spec, 2026-12-05)

These came with `MASTER_SPEC.md` and govern how the work is run:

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
