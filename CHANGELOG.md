# Changelog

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
