# Laree design system

One token file, two registers, two themes. Tokens live in `src/styles/tokens.css`, and this file says how to use them. `src/styles/tokens.test.ts` checks the contrast pairs and that every colour named here exists.

The app shell sets `data-register="athlete|coach"`. Light is the default theme; a person can pick dark, or follow their device, in their settings.

## 1. The idea

Laree has two halves, and they should never be mistaken for each other.

- **Athlete: sport colour.** A phone held in one hand. The day's sport fills the top of the screen edge to edge in its own colour, with the session's name as large as it will go. Everything under it is black on white in ruled rows.
- **Coach: the notebook.** It takes the place of a paper training book with a sticky note for each athlete. Each athlete has a tab colour, and that colour follows them: the tab, their picture and their tile on Overview. The week is a ruled page with a row a day and a cell each for AM and PM.

Everything else stays plain, so those two moves are what people remember.

## 2. Colour

### Palette

| Name | Hex |
|---|---|
| ink | `#1b2240` |
| paper | `#ffffff` |
| paper-2 | `#f3f5f9` |
| sand | `#e8ecf3` |
| track | `#0a5bc4` |
| track-ink | `#084a9f` |
| track-light | `#7db2ff` |
| sun | `#ffd83d` |
| amber | `#f08a24` |
| oxblood | `#b3261e` |
| infield | `#1a7044` |
| swim | `#0b7285` |
| bike | `#0b7a4b` |
| run | `#0a5bc4` |
| strength | `#4f576c` |
| night | `#12151f` |
| night-2 | `#1c2130` |
| night-3 | `#272d40` |
| chalk | `#eef1f8` |
| tab-1 | `#ffd83d` |
| tab-2 | `#ffb3c4` |
| tab-3 | `#a9e39a` |
| tab-4 | `#a8d4ff` |
| tab-5 | `#ffc08a` |
| tab-6 | `#d3c1ff` |

### Roles

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-bg` | `#ffffff` | `#12151f` | Page |
| `--color-surface` | `#f3f5f9` | `#1c2130` | Rail, sheets |
| `--color-surface-sunken` | `#e8ecf3` | `#0c0f17` | Inputs, table headers, a rest day |
| `--color-text` | `#1b2240` | `#eef1f8` | Text |
| `--color-text-muted` | `#59617a` | `#a5adc2` | Secondary text |
| `--color-link` | `#084a9f` | `#7db2ff` | Links |
| `--color-action` | `#1b2240` | `#eef1f8` | The main button and the open page in the rail |
| `--color-on-action` | `#ffffff` | `#12151f` | Its label |
| `--color-accent` | `#ffd83d` | `#ffd83d` | Highlight, always under ink |
| `--color-control-border` | `#737b95` | `#7e879f` | Edges of inputs |
| `--color-focus` | `#0a5bc4` | `#7db2ff` | Focus ring |
| `--color-danger` | `#b3261e` | `#ff8f85` | Destructive actions and serious flags |

### Sports

| Token | Light | Dark | Use |
|---|---|---|---|
| `--sport-run` | `#0a5bc4` | `#6aa8ff` | Run. The Laree blue: running comes first |
| `--sport-bike` | `#0b7a4b` | `#4fc58d` | Bike, as cross-training |
| `--sport-swim` | `#0b7285` | `#5ccfe0` | Swim, as cross-training |
| `--sport-strength` | `#4f576c` | `#a0a8bd` | Strength |

Those tokens are for glyphs and bars, and they lighten in the dark theme. The blocks on Today use `--palette-swim`, `--palette-bike`, `--palette-run` and `--palette-strength` instead, which are the same in both themes and carry white text. A sport also always has its glyph and its name.

### Zones, easy to hard

| Token | Light | Dark | Use |
|---|---|---|---|
| `--zone-1` | `#cfd8e6` | `#3a4259` | Zone 1 |
| `--zone-2` | `#7cc49b` | `#4fa676` | Zone 2 |
| `--zone-3` | `#ffd83d` | `#ffd83d` | Zone 3 |
| `--zone-4` | `#d9651a` | `#e87a30` | Zone 4 |
| `--zone-5` | `#a51f16` | `#c93a2e` | Zone 5 |

### Status

| Token | Light | Dark | Use |
|---|---|---|---|
| `--status-on-plan` | `#1a7044` | `#4fc58d` | Filled disc and check |
| `--status-partial` | `#ffd83d` | `#ffd83d` | Half disc with an ink outline |
| `--status-over` | `#6a4bb0` | `#b39cf0` | Hatched disc and up arrow |
| `--status-missed` | `#59617a` | `#b9c0d2` | Hollow ring |
| `--status-unplanned` | `#7f879e` | `#7e879f` | Grey disc and plus |

A status is a glyph and a word, with no box round it. Brand blue never means a status.

### Charts

| Token | Light | Dark | Use |
|---|---|---|---|
| `--series-fitness` | `#0a5bc4` | `#6aa8ff` | Fitness |
| `--series-fatigue` | `#b85a00` | `#f59a4a` | Fatigue |
| `--series-form` | `#1b2240` | `#eef1f8` | Form, dashed |
| `--chart-axis` | `#59617a` | `#a5adc2` | Axis labels |

## 3. Type

- Athlete: Archivo. Coach: Karla. Each register uses its one family for headings, text and numbers.
- Weights are 400 and 700. No italics, no stretched or condensed widths, no capitals for labels.
- Numbers use figures of even width so they line up. The monospaced face is for keys, codes and file names only.
- The type scale steps by 1.2 for athletes and 1.15 for coaches.

## 4. Building a screen

- Separate things with space and a hairline. A box is for something that lifts off the page, such as a sheet or a menu, and boxes never sit inside boxes.
- One main button a screen, in ink. Other actions are outlined or plain links.
- A label sits above its field, in sentence case. Do not put small headings above headings.
- Write in full words with commas. Do not join facts with dots.
- An athlete's row or tab uses `tabColour(id)` from `src/app/people.ts`. Text on a tab colour is always ink.
- The week chart is `WeekBars`: one bar a sport, with a line where the plan expects the athlete today.

## 5. Layout

- Athlete: one column, 16 px at the sides, a bar of five tabs at the bottom.
- Coach from 1024 px: the rail on the left and the work on the right. Under that, or on touch, the rail folds into Sections, and Calendar becomes the notebook page.
- Nothing scrolls the page sideways. Wide tables scroll inside themselves.
- Touch targets are at least 44 px for athletes and on any touch screen.

## 6. Accessibility

- Text is at least 4.5:1 on its ground, and glyphs, edges and focus rings at least 3:1.
- Colour never says anything alone: there is a word, a shape or a number too.
- Text follows the browser's size setting with no cap.
- Motion shows a change of state and stops under reduced motion.

## 7. Do not

- Add gradients, glows, shadows for decoration, or a coloured bar down one side of a box.
- Turn labels into pills.
- Bring back the race theme: bibs, pins, tape and track lanes belong to the logo only.
- Use a tab colour for anything but its athlete.
