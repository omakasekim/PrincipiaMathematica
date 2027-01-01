# PrincipiaMathematica — Unified Hard-Math Laboratories Workbench

A zero-backend, GitHub-Pages-ready computational mathematics laboratory uniting six Millennium-Prize-inspired and open-problem workbenches behind a single **Problem Selector Dropdown**, with the lab solvers executing client-side in a dedicated **Web Worker**. The small live pictures and the atlas compute in the page itself.

## Six Laboratories

1. **`VortexBlowup`** — 3D incompressible Navier–Stokes and Euler, pseudo-spectral with $2/3$ dealiasing, RK4 and adaptive CFL on grids up to $32^3$. Starts: Taylor–Green, anti-parallel tubes, perturbed ABC flow. Shows energy, enstrophy, the BKM integral, mid-plane $|\boldsymbol{\omega}|$ with particles in the velocity field, and strain alignment. The grids are far too coarse for conclusions on blow-up.
2. **`ZetaZero`** — Hardy $Z(t)$ by Euler–Maclaurin summation, compared with the Riemann–Siegel formula with two correction terms. Zeros by bisection, Gram points, spacings against the GUE surmise. The number of zeros found must equal $N(T)$ from the argument principle; the scan is refined until it does. Double precision, so a check and not a proof.
3. **`GoldbachSieves`** — Prime sieve, $r_2(n)$ for every even $n$ up to 80,000, Goldbach Comet against the Hardy–Littlewood formula, exponential sums $|S(\alpha; N)|$ with major and minor arcs, and the sieve bound $2x/\ln x$.
4. **`PvsNPWitness`** — Random $k$-SAT and $k$-XOR-SAT phase transitions with a CDCL solver (watched literals, 1-UIP learning, activity branching, geometric restarts) and Gaussian elimination over $\mathbb{F}_2$, and measured backbone fractions. Every model is checked against its formula; a search that reaches its limit counts as undecided.
5. **`YangMillsGap`** — $\text{SU}(2)$ lattice gauge theory in $d = 2, 3, 4$ with unit quaternions and Creutz heat-bath sweeps: plaquette against $I_2(\beta)/I_1(\beta)$ (exact for $d = 2$), Wilson loops, Creutz ratio and effective mass with jackknife errors, gauge-invariance check. The lattices are small: values lost in noise are marked.
6. **`HodgeCycles`** — Exact Hodge diamonds, Betti numbers and Euler numbers of smooth hypersurfaces, complete intersections and products, checked against the Chern class formula. Shioda's character tuples for Fermat varieties, and Fermat periods by tanh–sinh quadrature.

## The Atlas

100 equations from school level to research level, each with its symbols and a visual with sliders. The visuals compute what they show; the few that draw a model instead (for example the area law of Wilson loops) say so. Conjectures are named as such.

## Exports

JSON holds the result together with the parameters it was computed with. CSV holds all charts of the result (`chart,series,x,y,yErr`). A share link holds the current parameters, not the result.

## Build, Test & Run

```sh
npm install
npm test        # Reference values and invariants of the 6 labs, the atlas and the share links
npm run typecheck
npm run dev     # Local dev server
npm run build   # Production bundle -> dist/ (base: "./" for GitHub Pages)
```

The labs view loads first; the 100-Equation Atlas and KaTeX load when the Atlas tab is opened. Share links (`?state=`) only restore known labs, equations and in-range parameters. See [CHANGELOG.md](CHANGELOG.md).
