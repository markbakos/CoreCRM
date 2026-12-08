# Shared UI components

Reusable visual and interaction mechanics live in `src/shared/ui`. They do not import feature models, storage, or navigation. Domain compositions remain in their feature and supply content, formatting, and callbacks.

| Component | Responsibility | Current consumers |
| --- | --- | --- |
| `Button`, `IconButton` | Native button props, safe default button type, visual variants; icon buttons require an accessible label | App, pipeline controls, deal editor, board actions |
| `Avatar` | Person initials or organization initial, accessible name through native attributes, whitespace/empty-name handling | Profile and deal cards |
| `PageHeading` | Page title/description with optional composed actions | Pipeline and insights |
| `ActionCard.Root/Header/Title/Value/Metadata/Footer` | Independently composable parts of a button-backed summary card | Deal card; suitable for other openable records |
| `Board.Root/Column/AddItemButton` | Scrollable columns with title, count, composed summary/indicator/action and children | Pipeline board |

Shared element wrappers forward native props, including ARIA attributes and refs, and accept `className`. Compose content explicitly; avoid configuration flags that hide unrelated features inside one component. `ActionCard.Root` is a button: its content must not contain nested interactive elements. Use a separate layout when independent card actions are needed.

For example, an editorial board can use the same card and column structure without importing a deal:

```tsx
import * as Board from './shared/ui/Board';
import * as ActionCard from './shared/ui/ActionCard';

<Board.Root aria-label="Editorial work">
  <Board.Column title="Drafts" count={1} summary="1 article">
    <ActionCard.Root onClick={openArticle}>
      <ActionCard.Header>Editorial</ActionCard.Header>
      <ActionCard.Title>Accessible forms</ActionCard.Title>
      <ActionCard.Footer>Ready for review</ActionCard.Footer>
    </ActionCard.Root>
  </Board.Column>
</Board.Root>
```

`DealCard` maps deal-specific fields and actions into these parts. `PipelineBoard` owns stage grouping and USD summaries. Shared components remain independent of those domain decisions. Shared styles currently come from the application stylesheet; these components are internal app APIs, not a separately distributed package.
