# Design a new Share-Ride page

1. Identify the primary user, their goal, and the action or decision the page should support. Define its entry points and how users return or continue.
2. Determine the required data and interactions. Inspect existing API functions, hooks, providers, permissions, and similar screens for reusable behavior and conventions. Use the actual backend contract to decide what can be displayed and how to handle absent values.
3. Check [Approved Figma designs](figma-designs.md) for a matching frame. Use it for the target state where available. For a new layout, apply [Fresh Mobility colors](color-system.md) and [Component guidelines](component-guidelines.md) to establish hierarchy and choose patterns appropriate to the task.
4. Reuse existing native components and the app’s architecture. Keep screen-specific building blocks local until extracting them adds reuse or substantially improves readability. Give the new page its own layout when its purpose differs from existing screens.
5. Design the relevant initial, loading, empty, error, populated, disabled, and refreshing states. Fit the layout to narrow phones, long values, system text scaling, the keyboard, and safe areas. Run the [UI review checklist](ui-review-checklist.md) once the screen is implemented.
