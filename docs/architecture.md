# Application structure

The current application is a React/TypeScript client with a Vite static build. It provides a local evaluation workflow; it does not implement a trusted multi-user system.

`src/app` composes navigation, feature entry points and global styles. `src/features/pipeline` owns deal validation, filtering, summaries, evaluation fixtures, storage and editing. `src/features/insights` owns the chart integration and imports the pipeline's explicit public exports. Components use typed callbacks rather than access browser persistence directly. Storage validation is at the adapter boundary; invalid data is not silently replaced.

Feature-local state holds drafts and filters. Visible records and totals are derived from source records. No global store or provider hierarchy is needed for this slice. Navigation uses hash links, so static hosting requires no application route rewrites. Filter/deal deep links remain future work.

ECharts loads only when opening insights and registers only required chart, component and renderer modules. Its lifecycle owns resize observation and cleanup. An equivalent table exposes exact chart values.

The browser storage adapter is deliberately restricted to evaluation data. It is synchronous, capped at 500 records and does not support concurrent writers. Secure deployment will require a durable backend, identity, trusted-side validation/authorization, concurrent-update protection and operational recovery. Selecting those is separate from substituting a different storage function. No database schema or migrations have been created.

A server-rendered application or dedicated backend may be warranted by future deployment and access requirements. The static client keeps the current install simple while those choices are evaluated; it does not establish a production capacity guarantee.

Shared UI lives in `src/shared/ui`: native-compatible Button/IconButton, Avatar, PageHeading, ActionCard parts and Board columns/actions. Features compose those primitives with domain formatting and callbacks. No shared UI imports a feature. See [component APIs and reuse examples](components.md).
