# Amendments to the virtual-bench plan (2026-11-30)

These override `2026-11-18-virtual-bench.md` wherever they conflict. Exam is 2026-12-02.

1. **Port 8770, not 8765.** `http://127.0.0.1:8765` is taken by another local tool (the /learn
   quiz server). Every place the plan says 8765 (launcher, README, selftest, docs) uses **8770**.
2. **Op-amp is the LM741, not the LM324.** This year's Elektronika Unit 3 module uses an
   LM741 (8-pin DIP: 2 = inverting input, 3 = non-inverting input, 4 = V−, 6 = output, 7 = V+)
   on a dual ±5 V supply. Wherever the plan names LM324 (labels, parameters, docs), use LM741
   with typical 741 figures: GBW 1 MHz, slew rate 0.5 V/µs, output swing to within about
   1.5 V of each rail (so ±5 V rails give about ±3.5 V), short-circuit current about 25 mA,
   input common-mode range to within about 2 V of each rail. Keep the parameter object
   structure the plan defines; only the name and numbers change.
3. **Instrument reference is already extracted.** Verified notes read page by page from the
   two manuals exist and are the source of truth for labels, key names, menus, ranges and
   defaults. Do not re-read the PDFs:
   - Scope TEXIO DCS-1102B: `C:/Users/default.LAPTOP-TTHN82ES/learn/cache/junpro-responsi/notes/SC.md`
   - AFG UNI-T UTG932E: `C:/Users/default.LAPTOP-TTHN82ES/learn/cache/junpro-responsi/notes/AFG.md`
   - Page images, if a detail must be checked: `.../learn/cache/junpro-responsi/png/SCOPE_p<NNN>.png`, `AFG_p<NN>.png`
   Points that must be modelled faithfully because the exam tests them:
   - Cursor naming is reversed: **H Cursor** = two vertical lines (time); **V Cursor** = two
     horizontal lines (voltage). Cursor key once → H, twice → V. Select / the soft key cycles
     cursor 1 / 2 / both; VARIABLE moves them. H Unit: S, Hz, %, °. V Unit: Base, %.
     **"Set Cursor Positions As 100%"** sets the 0°–360° (or 0–100 %) reference to the
     current cursor spacing.
   - Coupling is cycled DC → AC → GND by pressing the Coupling bottom key repeatedly; status
     symbols "==" (DC) and "~" (AC).
   - Probe attenuation: CH → Probe → Attenuation (VARIABLE, 1-2-5 steps) or "Set to 10X";
     default 1X. The physical probe also has its own x1/x10 switch (model it as a separate
     switch on the bench).
   - Autoset does not turn channels on; fails below 20 Hz.
   - Trigger: Auto / Normal modes, Single is a separate key; 50% key; source CH1/CH2.
   - AFG: amplitude entered in Vpp/mVpp; per-channel Phase; Utility → CH Setting → Load
     (HighZ default / 50 Ω); Utility → System → Phase Sync (Independent / Sync); CH1/CH2 keys
     select the channel and toggle its output (backlight on = output on).
4. **Scope screen is 10 × 8 divisions** (as the plan already says).
5. Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`
   (replaces the Opus line in the plan's Global Constraints).
6. The repo already contains, from an aborted earlier start, untracked `README.md`,
   `package.json` and `tests/engine/{labels,smoke}.test.js`. Treat them as drafts: keep what
   matches the plan and these amendments, fix what does not (README mentions 8765 and LM324).
7. `stm32/` in the repo is unrelated finished work; do not touch it.
