# AILearn: DESIGN.md

> The visual system. Tokens live in `src/app/globals.css`; components use CSS modules next to them. Update this when the system changes.

## Look

Warm paper, ink and one blue. Light by default; dark is a full alternate, chosen with the header toggle (`<html data-theme="dark">`). Serif headings, system sans for text, mono for labels and numbers. No gradients, glass or decorative motion: the live diagram is the only thing that moves.

## Colour tokens

| Token | Use |
|---|---|
| `--bg`, `--surface`, `--sunken` | Page, cards, recessed areas |
| `--ink`, `--ink-2`, `--muted` | Text, secondary text, labels. All three reach 4.5:1 on `--bg`, `--surface` and `--sunken` |
| `--line`, `--lane` | Borders, diagram lanes |
| `--accent`, `--accent-soft` | Links, primary buttons, selection |
| `--on-accent` | Text on an accent fill. Never write `#fff` there: in dark mode the accent is light |
| `--accent-2`, `--warn` | Orange: warnings, callout labels |
| `--ok`, `--ok-soft`, `--bad`, `--bad-soft` | States. Always with a word or icon, never colour alone |

Engines draw SVG as strings and get the same colours through `readTheme()` (`src/components/scene/runtime.ts`). Text on a coloured fill uses the theme's `surface`.

## Type

`--serif` for h1 to h3, `--sans` for text (17 px, 1.65), `--mono` for eyebrows, numbers, code and lab data. Text lines stay under about 780 px.

## Components

- **Buttons**: `.btn`, `.btn.primary` (one per area), `.btn.big`, `.btn-row`. Small tools use the lab's `iconBtn`.
- **Diagnosis box** (`lab/shell/Diagnosis.tsx`): pill, one bold sentence, why, one button. "Fix it here ›" lights up a setting; any other label acts at once.
- **Highlight**: `Spot`, or the `highlight` prop on the shared controls, outlines a setting and scrolls to it.
- **Callout, Term, Drill, Prose** (`components/content`): the building blocks of reference pages.
- **Tables** with three or more columns turn into labelled rows on phones (`StackTables`).

## Rules

- No coloured side stripes on boxes. Use a full border with a soft fill.
- Boxes that carry a state use the `-soft` fill and a border mixed from the state colour.
- Radius: 7 to 10 px for controls, 11 to 16 px for cards.
- Motion shows cause and effect in a diagram. Nothing else animates, and reduced motion is respected.
- Phones: check 375 px. The page never scrolls sideways; wide things scroll inside themselves or stack.
