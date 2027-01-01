# Changelog

## [1.2.2] - 2027-01-02

### Fixed
- Atlas on a phone or a narrow window: the chosen equation covered the list, which was left a few pixels wide. The list now stands above the equation, each over the full width.
- Laboratories on a phone: the lab picker was wider than the screen, so the whole page scrolled sideways.
- Atlas: a long formula was squeezed to a strip with two scroll bars, and cards with fractions showed a scroll bar they did not need.

### Added
- 4 new tests (78 in total) of the page layout by screen width.

## [1.2.1] - 2027-01-02

### Fixed
- HodgeCycles: changing to a variety of lower dimension could blank the whole page. The period integral is now named as one of the Fermat curve.
- Atlas: an equation used the slider values of the last one for a moment, and going from #88 to #89 froze the page for about 20 seconds. The picker named the wrong equation under a filter, the cursor readout was off on wide and narrow pages, and "Jump to lab" started its run twice.
- ZetaZero: the picture of ζ(1/2 + it) used all of one processor core. It now draws once per frame.
- Charts: bars stand on zero and are no longer cut at the border, a conserved energy is drawn flat, long axis numbers keep their first digits, and both y axes are named. The mouse wheel scrolls the page over a chart that is not zoomed.
- A solver or atlas file that fails to load no longer leaves the page blank or "Running…" forever.
- YangMillsGap: correlator errors larger than 0.9 of the value were cut in the chart and the exports. Changing to four dimensions kept a lattice size that was not used.
- GoldbachSieves: the circle method ignored its own N when it was larger than the range of the comet.
- Share links no longer carry values that the solver would change without a word.
- Pausing an animation keeps the picture where it is.

### Added
- Atlas cards work from the keyboard, charts and pictures have names for screen readers, every animation can be paused, and the system's reduced-motion setting is respected.
- 31 new tests (74 in total), among them tests of the page itself.

### Changed
- VortexBlowup runs 1.5 to 2.2 times as fast, and PvsNPWitness 1.2 to 1.7 times, with the same results.

## [1.2.0] - 2026-12-24

### Fixed
- YangMillsGap: the heat bath sampled a wrong distribution (`rng() * rng()` where one squared random number is needed). At a = 1 the mean link was 0.2498 instead of 0.2402. The two-dimensional plaquette now follows the exact I₂(β)/I₁(β). The strong-coupling check passed without a test when no point was at strong coupling. The correlator showed absolute values of noise as a mass; it now has errors.
- ZetaZero: above t = 45 zeros were printed with 9 decimals but were right to 3 or 4. The zero count allowed an error of 2; it now must equal N(T) from the argument principle. The table shows the true index of each zero. The Riemann–Siegel correction had wrong limits at p = 1/4 and 3/4.
- GoldbachSieves: the Hardy–Littlewood base curve had no points, some ranges had no n divisible by 6, "verified" covered a sample only, and the peak at α = 1/6 counted as a minor arc.
- PvsNPWitness: a restart could drop a learned unit clause; a search that reached its limit counted as unsatisfiable; the XOR backbone was the rank; the 2-XOR and 4-XOR thresholds were wrong (now 0.5 and 0.977).
- HodgeCycles: the period for degree 2 was shown as 1 (it is π/2). Degrees that cannot be used were dropped in silence and now give an error. The drawn Fermat curve did not satisfy its equation.
- VortexBlowup: strong flows stopped before the final time without a word. The energy check now covers every step. The particles followed contours of the vorticity; they now follow the velocity.
- Atlas: corrected statements 4, 37, 39, 40, 43, 47, 55, 58, 61, 64, 79, 83, 84, 87, 88, 90, 93, 96 and 99, among them the sign of the Yang–Mills action and the operator to which the index formula applies. About 45 visuals did not show their equation (Einstein's equations and the index theorem had an elliptic curve), had sliders without effect, or drew invented curves (3-SAT); they are replaced by computed ones.
- Exports joined new slider values with an old result; the CSV held only the first chart; "copied" appeared when copying had failed. A new run waited for the old one to end. Results of other parameters are now marked.

### Added
- Reference tests against published zeros, exhaustive SAT search, exact Bessel ratios, direct Fourier sums, exact integers and closed forms (43 tests in total).

## [1.1.0] - 2026-12-22

### Fixed
- A share link (`?state=`) naming an unknown lab blanked the whole page, and any parameter in the link went straight to the worker (for example `nMax: 1e10` asked the Goldbach sieve for a 10 GB array). Share state now goes through `parseShareState` (`src/state/shareState.ts`): unknown labs, views and equation ids are dropped, and each parameter must match its type and the UI's range or it keeps its default.
- `npm audit`: 6 advisories (3 critical, 3 moderate, all in the Vite/Vitest dev toolchain) down to 0.

### Changed
- The 100-Equation Atlas, with KaTeX and its stylesheet, now loads on first use instead of with the labs view. First-load JS 518.34 kB to 185.83 kB (gzip 162.50 to 61.23 kB) and CSS 40.73 kB to 11.01 kB (gzip 10.87 to 2.86 kB); the atlas chunk is 335.49 kB (gzip 102.50 kB). The chunk-size warning is gone.
- Vite 5 to 8, `@vitejs/plugin-react` 4 to 6, Vitest 2 to 5; build 558 ms to 230 ms on the same machine. Added an `npm run typecheck` script; the Pages workflow builds on Node 24.
- 4 new tests (14 in total).

## [1.0.0]

- Initial release.
