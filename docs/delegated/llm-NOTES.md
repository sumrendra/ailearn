# Notes: `LlmEngine` TypeScript Port

## Changes from `docs/delegated/llm-sample.js`

- **Removed DOM, browser globals, and loop/UI wiring:** Dropped `root`, `uid`, `svg`, `cap`, `outEl`, `this.q(...)`, `paused` and the pause button, `E.loop`, `window.Explainer` (`E.css`, `E.esc`, `E.reduced`), `window.LLM`, and `performance.now()` text-update throttling.
- **Pure SVG rendering & `Theme` injection:** `render(theme)` returns the SVG inner markup string directly using `Theme` colours (`--ink` → `ink`, `--muted` → `muted`, `--line` → `line`, `--lane` → `lane`, `--surface` → `surface`, `--accent` → `accent`, `--accent-2` → `accent2`, `--accent-soft` → `accentSoft`, `--warn` → `warn`) and a local `esc()` helper matching `docs/delegated/replication-example.ts`.
- **Pointer handler replaced by `setAttention(row)`:** Dropped the `svg` `pointerdown` listener in favour of `setAttention(row: number)` (which updates `state.attn` only when `state.focus === "attn"`), while keeping `data-row="${i}"` and `style="cursor:..."` in the SVG output so a host React component can delegate clicks.
- **Seeded PRNG & `reducedMotion` from `LlmOptions`:** Replaced `E.reduced` with `Boolean(options?.reducedMotion)` and replaced `Math.random()` in `sample()` with an explicit `random: () => number` parameter. `LlmEngine` injects `options?.random ?? rng(1337)` using the sample's hash-mixing PRNG (note `rng(0)` is a fixed point at `0`, so a non-zero seed is used).
- **Public API & defensive copies:** Renamed `onChange` to `onToken`, added `metrics()` returning `{ tokens, temp, topP }`, added `promptLength` and `phase` getters, and made `tokens` and `distribution` getters return shallow/object copies so callers cannot mutate internal state.
- **Safe state normalization & `configure()`:** `normState` uses nullish coalescing (`??`) and `configure()` assigns only defined fields (`!== undefined`) like `ReplicationEngine.configure`, avoiding accidental `undefined` overwrites while keeping the sample's no-reset semantics (`play: true` starts from `"idle"` or resets from `"done"`).

## Sample bugs found and fixed

1. **Stale `this.once` flag across `reset()` / `setState()`**
   - *Sample bug:* `reset()` did not reset `this.once` to `false`. If `stepOnce()` was interrupted before `"append"` completes by `setState({ pulse: true, play: false })`, `this.once` remained `true`, causing `update()`'s `if (S.pulse && !S.play && !this.once)` guard to skip pulse looping and instead sample/append a token.
   - *Fix:* Reset `this.once = false` inside `reset()` (`stepOnce()` sets `this.once = true` after `this.reset()`, so stepping from `"done"` still works).
   - *Test:* `LlmEngine > resets stale stepOnce state when reset/setState switches to pulse mode` in `src/engines/llm/generation.test.ts`.

2. **Prototype-property lookup in `nextDist()`**
   - *Sample bug:* `M[a + "|" + b] || M[b]` looks up keys along `Object.prototype` on a plain object, so tokens like `"toString"` or `"constructor"` match prototype methods and throw when `.slice()` is called.
   - *Fix:* Check `Object.hasOwn(M, ...)` before reading `M[...]`.
   - *Test:* `nextDist > handles Object.prototype property names safely without crashing`.

3. **`shape()` edge cases for `topP <= 0` and unsorted input at `temperature <= 0.02`**
   - *Sample bug:* When `topP <= 0`, `cum < topP - 1e-9` is `false` even at index `0`, marking all tokens `cut: true` with `p: 0` (leaving `describe()` with an empty `Most likely next:` list). Also, `temperature <= 0.02` unconditionally assigned `p = 1` to index `0` even if `shape()` was called directly with an unsorted `Dist`.
   - *Fix:* Find `maxIdx` (first index of maximum probability — identical to `0` for `nextDist()`'s sorted output) for `temperature <= 0.02`, and keep `keep[maxIdx] = true` if no token passes `cum < topP - 1e-9` (identical to the sample for all `topP > 1e-9`). Also guard empty `d` and `z <= 0`.
   - *Test:* `shape > keeps the top token when topP <= 0 and picks max weight on unsorted input at temp 0`.

4. **Lower-bound guard for attention row index**
   - *Sample bug:* `Math.min(S.attn, lastRow)` did not clamp negative values, which would cause `toks[q].trim()` in `describe()` to throw.
   - *Fix:* Ignore negative or non-finite values in `setAttention()` and clamp with `Math.max(0, Math.min(..., lastRow))` in `render()` and `describe()`.
   - *Test:* `LlmEngine > setAttention(3) updates caption when focus === 'attn' and ignores calls otherwise`.

## Uncertainties / edge-case choices

- **`configure()` with `prompt` or `pulse`:** Followed `docs/delegated/llm-sample.js` and the brief (`// sample's configure (no reset; play:true starts generating)`): `configure({ prompt })` does not reset `toks`, and `configure({ pulse: true })` from `"idle"` does not start `"fwd"`. If the sandbox UI later changes prompts or toggles `pulse` via `configure()`, it should either use `setState()` or extend `configure()`.
- **`reducedMotion` scope:** Applied `this.reduced` only to the `"append"` flying-token interpolation `kk` (matching `E.reduced` in the sample), leaving the `"dist"` bar-growth `scale` unchanged for exact frame-by-frame parity with the prototype.
- **Caption wording:** Kept `describe()` strings verbatim (including `"The prompt is ..."` when generated tokens are present and `"Click another token to see its attention."` in `"attn"` mode) so captions match the prototype exactly.
