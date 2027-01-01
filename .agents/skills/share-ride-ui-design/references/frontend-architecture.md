# Share-Ride frontend architecture

## Component reuse

- Inspect the screen, shared components, theme, hooks, Context providers, and API modules. Match Expo Router conventions and existing paths. Select the smallest set of scoped UI changes.
- Reuse or improve existing buttons, inputs, headers, cards, route timelines, pickers, passenger counters, filters, status badges, result rows, skeletons, and state views. Check `components/ui.jsx` for shared spacing, width, and radius helpers, `withAlpha`, `PressScale`, `SkelBox`, and `ShimmerCard`. Reuse the behavior and update stale style values only when needed for the task.
- Consult shadcn MCP for component patterns when helpful. Adapt them to native primitives or existing native component libraries. Use React Native Reusables if it is configured for the app and fits the task. Keep DOM elements, browser-dependent libraries, and web-only shadcn/ui components out of Expo screens. Web packages may reuse their own shadcn/ui setup where appropriate.
- Keep screen-specific components local until reuse is useful. Preserve keyboard, focus, announcements, disabled and loading states, and safe-area behavior.

## Data and integration

- Follow the existing Screen → Custom Hook → API Layer → Backend Service flow and use Context for shared state where appropriate. Before adding an integration, inspect the existing API functions, hooks, and Context providers. Reuse the shared HTTP client, existing API functions, and auth and token handling. Keep HTTP requests out of presentational components and avoid duplicating integrations.
- Preserve request and response contracts, normalization, availability and filtering rules, navigation parameters, authorization for drivers and passengers, validation, loading, errors, retry, refresh, and polling. Display values supported by the response. Inspect sources when a data field or icon meaning is unclear, and ask only if the missing information materially affects the work.
- Render live application values for dynamic content. Treat mockup values as examples and show an explicit fallback when a value is unavailable. Use mocks when the user explicitly requests them or for an isolated visual prototype. Backend contract changes and unrelated screen refactors are outside a scoped visual edit.
