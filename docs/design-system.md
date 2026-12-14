# Design system

The rules that keep every screen looking and behaving the same. They apply to every change that touches the interface. If a rule gets in the way, change the rule here first, then the code.

The goals are consistent spacing, one look for every control, predictable states, and no one-off styling. People should never see a screen that looks different from the next because it was built on a different day.

## Principles

1. **One source of truth.** Every colour, space, size, radius, shadow and duration comes from a token in `src/shared/ui/tokens.css`. Feature code never contains a raw colour, a pixel value or a font size.
2. **Components, not classes.** Features compose components from `src/shared/ui`. They do not invent class names for layout, spacing or colour. If a screen needs something that does not exist, add a component (or a variant) to `shared/ui` and use it from there.
3. **Native first, then styled.** Use `button`, `a`, `label`, `table`, `dialog` and `fieldset` before ARIA. The shared components wrap them; they do not replace them.
4. **Every state is designed.** Rest, hover, focus-visible, active, disabled, busy, empty, loading, error and success all look intentional.
5. **Density is fixed.** CoreCRM is a dense work tool. There is one density, set by the control size tokens. Do not make a screen "roomier" with local padding.

## Tokens

All tokens live in `src/shared/ui/tokens.css`.

### Space: 4 px grid

| Token        | Value | Use                                                          |
| ------------ | ----- | ------------------------------------------------------------ |
| `--space-1`  | 4 px  | icon-to-text gap inside a control, tight pairs               |
| `--space-2`  | 8 px  | gap between related controls, between a label and its field  |
| `--space-3`  | 12 px | padding inside compact surfaces, gap between fields in a row |
| `--space-4`  | 16 px | gap between fields in a form, padding inside cards           |
| `--space-5`  | 20 px | page padding, section padding                                |
| `--space-6`  | 24 px | gap between sections, dialog body padding                    |
| `--space-8`  | 32 px | large separation, empty-state padding                        |
| `--space-12` | 48 px | hero and auth spacing                                        |

Only these values are used. Half steps do not exist. The rhythm is:

- **Inside a control:** `--space-1` between icon and text.
- **Related controls** (button row, filters): `--space-2`.
- **Fields in a form:** `--space-4`.
- **Sections of a page or dialog:** `--space-6`.
- **Page edge:** `--space-5` (`--page-padding`).

### Type

One family (Inter, then system). Base size is 13 px.

| Token        | Size  | Use                                          |
| ------------ | ----- | -------------------------------------------- |
| `--text-xs`  | 11 px | counts and badges                            |
| `--text-sm`  | 12 px | labels, hints, table headers, secondary text |
| `--text-md`  | 13 px | body, controls, table cells                  |
| `--text-lg`  | 14 px | section headings (`h2`)                      |
| `--text-xl`  | 16 px | page headings (`h1`)                         |
| `--text-3xl` | 24 px | sign-in and setup titles                     |

Weights: `--weight-regular` 400, `--weight-medium` 500 (labels, buttons), `--weight-semibold` 600 (headings, emphasis). No other weights. Line heights: `--leading-tight` 1.4 for headings, `--leading-normal` 1.6 for text. Numbers in tables and totals use tabular figures.

Copy rules: sentence case for headings and buttons; buttons say what they do ("Save deal", not "Submit"); loading text ends with an ellipsis ("Saving…"); errors say what happened and what to do next; counts use numerals and are pluralised correctly ("1 company", "2 companies").

### Controls

One height scale for buttons, inputs, selects and anything else you press or type in.

| Token          | Height | Use                                              |
| -------------- | ------ | ------------------------------------------------ |
| `--control-sm` | 28 px  | dense toolbars, icon buttons, table actions      |
| `--control-md` | 32 px  | **default everywhere**                           |
| `--control-lg` | 40 px  | sign-in, setup, and the primary action of a page |

On touch screens (`pointer: coarse`) every control is at least 40 px. Controls have `--space-2` vertical and `--space-3` horizontal padding (less for sm), `--radius-md`, a 1 px border, and the focus ring below.

### Shape and depth

- Radius: `--radius-sm` 4 px (badges, checkboxes), `--radius-md` 6 px (**default**: controls, cards, notices), `--radius-lg` 10 px (dialogs and floating panels), `--radius-full` (avatars, dots).
- Shadow: `--shadow-sm` for raised cards, `--shadow-md` for popovers, `--shadow-lg` for the side dialog. Nothing else has a shadow.
- Layers: `--z-sticky` and `--z-popover`. Dialogs use the browser's top layer and need no z-index.

### Colour: by role, never by hue

Text: `--text`, `--text-heading`, `--text-secondary`, `--muted`, `--text-faint`. Surfaces: `--surface`, `--surface-subtle`, `--surface-tint`, `--surface-hover`, `--surface-pressed`, `--surface-active`. Lines: `--line`, `--border-control`, `--border-strong`, `--border-soft`, `--border-hover`. Brand: `--accent`, `--solid`, `--solid-hover`. Status backgrounds and text: `--danger-*`, `--warning-*`, `--success-*`, `--info-*`. Add a token before adding a colour, and give it a role name, not a colour name.

Status is never carried by colour alone: it also has text, and errors use `role="alert"`.

### Focus, motion and touch

- Every interactive element shows a 2 px `--focus` outline with `--space-1` offset on `:focus-visible`. Never remove an outline without replacing it.
- Transition only named properties (`background-color`, `border-color`, `color`, `opacity`, `transform`) for `--duration-fast`. Never `transition: all`. Everything stops under `prefers-reduced-motion`.
- Interactive elements set `touch-action: manipulation`.

## Layout

- The app is a fixed sidebar plus a main column. The main column is a stack of full-width regions (page heading, toolbar, content), each with `--page-padding` at the sides.
- Forms are one column, `--space-4` between fields, a maximum of `--measure-form` (880 px) wide on settings pages and 360 px on sign-in and setup. Two fields sit side by side only when they are short and closely related (a value and its currency).
- A button row (`Actions`) sits `--space-4` below the last field, aligned to the start on a page and to the end in a dialog footer. The main action is `primary`; there is at most one primary button in view.
- Group related fields with a heading (`FormSection`), not by decorating them with boxes. Do not nest bordered boxes.
- Text containers handle long content: set `min-width: 0` on flex and grid children and let text wrap or truncate with a reason to read the full value.

## Components

Everything is imported from `src/shared/ui`. Each component forwards native props and `className`, keeps its structure and accessibility inside, and has no knowledge of the CRM.

| Need                                                   | Component                                                                                                                                                                   |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Action                                                 | `Button` (`default`, `primary`, `text`; `size` `sm` `md` `lg`), `IconButton`, `ButtonLink` (navigation that looks like a button)                                            |
| Vertical rhythm                                        | `Stack` (`gap` `sm` `md` `lg`)                                                                                                                                              |
| Checkbox with its text, label before a compact control | `CheckboxField`, `InlineField` (filters, sorting, toolbars)                                                                                                                 |
| Row of buttons                                         | `Actions` (`align` `start` `end`)                                                                                                                                           |
| Label + control + hint + error                         | `FormField`, with `FormSection` and `FormPair` for grouping                                                                                                                 |
| A form on a page                                       | `Form` (a `Stack` for fields plus an `Actions` row)                                                                                                                         |
| One of several options with explanations               | `RadioCardGroup`, `RadioCard`                                                                                                                                               |
| A message                                              | `Notice` (`error`, `warning`, `success`, `info`; `isPageLevel` when it sits directly in a page region), `Hint` (muted help text), `StatusMessage` (loading and empty lines) |
| Nothing here yet, or a failed load                     | `EmptyState`, `ErrorState` (message, Retry and extra actions)                                                                                                               |
| Tabular data                                           | `DataTable` (paged, sortable) or `TableScroll` around a native `table`                                                                                                      |
| Page regions                                           | `PageHeading`, `Surface` (padded content area, optional measure), `Collection` (toolbar + list + pagination)                                                                |
| Navigation between sections                            | `TabNav`                                                                                                                                                                    |
| Sign-in and setup pages                                | `AuthPage`, `AuthPanel`                                                                                                                                                     |
| Overlays                                               | `EditorDialog`, `Popover`, `ActionMenu` (links and actions behind one trigger), `CheckboxMenu` (tick any combination of options)                                            |
| Several checkboxes for one question                    | `CheckboxGroup` (fieldset with a legend)                                                                                                                                    |
| Selected rows and what to do with them                 | `Collection.SelectionBar` (count, select all matching, actions as children)                                                                                                 |
| Building a filter                                      | `FilterBuilder` (typed fields and operators, nested all/any)                                                                                                                |
| Picking a record                                       | `RecordPicker`, `ViewSwitcher`, `SearchField`, `CurrencySelect`                                                                                                             |
| Drag and drop                                          | `Board`, `ActionCard`, `Sortable`                                                                                                                                           |
| A short label or status, such as a due date            | `Chip` (`neutral`, `danger`, `warning`, `success`, `info`)                                                                                                                  |
| Sections inside one overlay                            | `Tabs` with `TabPanel`, or `EditorTabs` for editor sheets                                                                                                                   |
| History of events                                      | `Timeline.Root`, `Item`, `Header`, `Time`, `Body`                                                                                                                           |
| A message that can be undone                           | `ToastProvider` and `useToast`                                                                                                                                              |
| Search and jump to anything                            | `CommandPalette`                                                                                                                                                            |
| A month of days to pick from                           | `CalendarGrid` (keyboard grid; the caller owns the chosen day and what is listed beside it)                                                                                 |
| Text only for screen readers                           | `VisuallyHidden`                                                                                                                                                            |

Choose by purpose, not by looks: an inline message about a failed save is a `Notice`, not a styled paragraph. A group of options that need a sentence each is a `RadioCardGroup`, not a styled `fieldset`.

### Variants, not booleans

Differences in look are a `variant` or `size` prop with a closed set of values. Do not add `isBig`, `isRed` or a prop per colour. If the same look is wanted in three places, it is a variant; if it is wanted in one, reconsider.

## Writing a new screen

1. Start from a `PageHeading`, then the regions it needs. Use `Surface` for padded content and `Stack` for rhythm.
2. Fields are always `FormField`. Messages are always `Notice`, `Hint` or `StatusMessage`. Empty collections are always `EmptyState`.
3. Do not write CSS for spacing, colour or type in a feature. If you need a new arrangement, add a layout component to `shared/ui` with its own stylesheet.
4. Check the screen at 1360 px and at 390 px wide, with the keyboard only, and with long text in every field.

## Checklist for review

- No raw hex, rgb, px size, font size, `z-index` or shadow outside `tokens.css` and a component's own stylesheet.
- No class names in feature code other than ones from a shared component's public API.
- Every control has a visible label (or `aria-label` if it is icon-only), a visible focus state, and a disabled and a busy state.
- Messages use the right role: errors `alert`, results `status`.
- Spacing follows the rhythm above, and nothing is aligned by margin hacks.
- Headings go `h1` for the page, `h2` for sections, `h3` for groups.
