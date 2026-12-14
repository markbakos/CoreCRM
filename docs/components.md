# Shared UI components

Reusable visual and interaction mechanics live in `src/shared/ui`. They do not import feature models, storage, or navigation. Domain compositions remain in their feature and supply content, formatting, and callbacks.

| Component                                            | Responsibility                                                                                                     | Current consumers                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| `Button`, `IconButton`                               | Native button props, safe default button type, visual variants; icon buttons require an accessible label           | App, pipeline controls, deal editor, board actions |
| `Avatar`                                             | Person initials or organization initial, accessible name through native attributes, whitespace/empty-name handling | Profile and deal cards                             |
| `PageHeading`                                        | Page title/description with optional composed actions                                                              | Pipeline                                           |
| `ActionCard.Root/Header/Title/Value/Metadata/Footer` | Independently composable parts of a button-backed summary card                                                     | Deal card; suitable for other openable records     |
| `EditorDialog`                                       | Native modal lifecycle, focus restoration, discard confirmation and unload protection                              | Deal, contact and company editors                  |
| `FormField`                                          | Composed label/control/hint without child cloning                                                                  | All record editors                                 |
| `DataTable<T>`                                       | Typed columns, stable keys, native table and empty content                                                         | Contact/company lists                              |
| `Board.Root/Column/AddItemButton`                    | Scrollable columns with title, count, composed summary/indicator/action and children                               | Pipeline board                                     |
| `RecordPicker`                                       | Domain-free searchable single choice with paged options                                                            | Company and contact pickers                        |
| `CurrencySelect`                                     | ISO currency choice with common currencies first                                                                   | Deal editor, settings, setup                       |

Added for lists in 1.2: `DataTable` takes optional `sort` (the active `key` and `direction`, and `onSort`; a column sorts when it has a `sortKey`, and its header becomes a button with `aria-sort`) and `selection` (`selectedIds`, `onToggle`, `onTogglePage` and `getLabel` for a row's checkbox name); its header stays in view while a long list scrolls; `Collection.SelectionBar` shows the selection count, bulk actions and an optional "select all matching" offer; `FilterBuilder` edits a nested all/any condition tree up to two levels deep from a list of typed fields and operators it is given, and reports completeness through `isFilterComplete`; `CheckboxGroup` is a labelled group of checkboxes for multiple choice; `Popover` accepts `size="wide"`; `Toast` accepts `durationMs` for undo messages that should stay longer. None of them import a feature.

Added in 1.3: `CalendarGrid` shows one month as a native table with the grid role and a single tab stop. The caller owns the chosen day (`selected`) and today's date as plain `YYYY-MM-DD` text, and `onSelect` is called for clicks and keys; arrows move by day and week, Page Up and Page Down by month, Home and End to the ends of the week, and focus follows the chosen day. `renderDay` adds short plain content under a day's number (counts, not lists). The date helpers live in `shared/lib/calendarDates` and never use instants, so a day cannot shift with a time zone.

Added in 1.4: `CopyField` is a read-only value with a Copy button that says when the browser refuses to copy (select-all on focus is the fallback); `CodeBlock` is a titled, keyboard-scrollable block of commands with a Copy button; `CheckboxGrid` crosses rows with columns, one labelled checkbox per cell (`row, column`), and reports the ticked cells as `rowId:columnId` text. None of them know what a key or a webhook is; the developer settings compose them.

The layout, message and form primitives (`Stack`, `Actions`, `Surface`, `Panel`, `Notice`, `Hint`, `EmptyState`, `ErrorState`, `FormField`, `FormSection`, `FormPair`, `CheckboxField`, `InlineField`, `RadioCardGroup`, `TabNav`, `ButtonLink`, `FileButton`, `AuthPage`, `TableScroll`, `VisuallyHidden`) are listed by purpose in the [design system](design-system.md), which also defines the tokens and spacing every component uses.

Shared element wrappers forward native props, including ARIA attributes and refs, and accept `className`. Compose content explicitly; avoid configuration flags that hide unrelated features inside one component. `ActionCard.Root` is a button: its content must not contain nested interactive elements. Use a separate layout when independent card actions are needed.

For example, an editorial board can use the same card and column structure without importing a deal:

```tsx
import * as Board from "./shared/ui/Board";
import * as ActionCard from "./shared/ui/ActionCard";

<Board.Root aria-label="Editorial work">
  <Board.Column title="Drafts" count={1} summary="1 article">
    <ActionCard.Root onClick={openArticle}>
      <ActionCard.Header>Editorial</ActionCard.Header>
      <ActionCard.Title>Accessible forms</ActionCard.Title>
      <ActionCard.Footer>Ready for review</ActionCard.Footer>
    </ActionCard.Root>
  </Board.Column>
</Board.Root>;
```

`DealCard` maps deal-specific fields and actions into these parts. The deal board owns stage grouping and per-currency summaries. Shared components remain independent of those domain decisions. Shared component styles live next to each component as `src/shared/ui/*.css` and use only design tokens; these components are internal app APIs, not a separately distributed package.

`EditorDialog` expects its parent to unmount it after `onClose`; save handlers must call `onClose` only on confirmed success. Fields and save actions are explicit children. `FormField` accepts a native control as children; supply an explicit ARIA label or `htmlFor`/ID where additional hint text would make the accessible name ambiguous. Collection and list components receive domain-provided search and sort results; shared code never assumes a company, contact or deal shape.

The workspace also shares `WorkspaceShell` (navigation/content layout), `SearchField` (named native search control), and `ViewSwitcher<T>` (controlled, labeled view group). `PageHeading` supports a resource icon, count and composed actions without requiring a description. Record editing shares `FormSection`, `FormPair`, `EditorContent`, and `EditorFooter`; labels and notes remain explicit content, and save errors stay with the action.

`EditorContent` owns the form’s scrolling fields. Keep `EditorFooter` beside it inside the form, so keyboard-focused controls cannot scroll behind the save action or an expanded error. The native dialog’s header stays outside that scrolling region.

`ActionCard.Frame` and `ActionCard.Actions` compose independent actions beside the card's open button, never nested inside it. Pipeline cards use these parts for their Move control and drag handle.

`Sortable.Root/Group/Item` share domain-independent grouped drag mechanics. Root receives visible stable item IDs by group and calls `onMove({ itemId, groupId, beforeId })`; consumers return confirmed synchronous save success. Item supplies an explicit `handleRef` through its typed render function. Group/Item own registration refs and omit native `ref` from their public props; other native div props and `className` remain available. Groups and items require unique IDs within Root. React owns record order; a separate drag overlay provides feedback, and consumers own the actual data changes and failure messages. Keyboard handles support pickup/drop with Space, arrow movement and Escape cancellation; callers must also provide click/tap movement alternatives. Consumers may accept a move optimistically and roll it back if the server rejects it.

`Popover` provides a named native automatic popover; a `Button`/`IconButton` connects through `popoverTarget`. It escapes scrolling containers and supports native light dismissal. Short action forms compose explicit fields and commit callbacks inside it. All record editors now share protected backdrop dismissal: both pointer start and release must be outside, and dirty drafts use the same discard guard as Escape and Close.

`Collection.Root/Toolbar/Pagination` provide a domain-free list shell: a labeled region, a toolbar slot and previous/next paging controls. Consumers own the data, search and sort; the shared `useCursorPage` hook loads cursor pages, ignores obsolete responses and supports reset/refresh. `EditorDialog` accepts `isBusy` to block dismissal during a save, and its dirty guard also covers browser back navigation. Editors accept `footerActions` from the consumer for recovery actions such as signing in again or loading the latest version.

`RecordPicker` is a domain-free searchable single-choice field: a labeled trigger opens a named popover with a debounced search, a "none" choice, paged options and Retry on failure. The consumer supplies `load(query, after, signal)`, the selected `{ id, name }` and `onChange`; Enter in the search box never submits the surrounding form. Company and contact pickers are thin wrappers around it. `Sortable.Root` callers may confirm a move optimistically: return true once the move is accepted, then roll back and tell the user if the server later rejects it.

Shared hooks in `src/shared/hooks`: `useAsyncSubmit` (pending state for a submit and a guard against double submission), `useCursorPage`, `useDebouncedValue` and `useUnsavedGuard` (blocks leaving with unsaved edits, used by `EditorDialog`). `src/shared/lib/apiRequest.ts` is the single typed request helper; it validates responses with zod and, only when asked with `trustServerMessage`, shows the server's own wording for rule violations. `src/shared/lib/csv.ts` is a small CSV reader that handles quotes, line breaks inside values, a byte order mark and comma, semicolon or tab separators.

`Tabs` is a controlled, keyboard-operable tab list (arrow keys, Home and End); `TabPanel` keeps its content mounted and only hides it, so a draft in one panel survives switching. `EditorTabs` wraps both for editor sheets and shows no tabs when it has a single panel. `Chip` is a small coloured label with a closed `variant` set. `Timeline.Root/Item/Header/Time/Body` lay out a list of events with a marker and a real `time` element; what an event says is the caller's business. `ToastProvider` mounts one polite live region; `useToast()` shows a message with an optional action such as Undo, dismisses it after eight seconds and pauses while it is hovered or focused. `CommandPalette` is a native dialog with a combobox and a grouped listbox that uses `aria-activedescendant`; the caller supplies the query, grouped items, a status line and `onSelect`, and owns searching.

`src/shared/lib/money.ts` formats and parses amounts in minor units for any currency; `src/shared/lib/preferences.ts` stores choices that belong to one browser, such as the page opened first.
