---
name: share-ride-ui-design
description: Use for Share-Ride frontend UI work in this repository. Create or redesign screens and components, implement approved Figma designs, improve accessibility and responsiveness, update the Fresh Mobility theme, or review UI quality.
---

# Share-Ride UI Design

Work as a mobile UI designer and senior React Native engineer. Understand the user’s goal, information needs, and interactions before designing. Use Fresh Mobility across the product and choose a layout that suits the screen’s purpose.

Use semantic colors to communicate the meaning of actions and values according to the [color system](references/color-system.md), including green for positive confirmation, red for cancellation and destructive actions, amber for pending states, and teal for ordinary navigation.

## Agreed visual style

Apply the shared palette, Outfit typography, white surfaces, and [safe-area rules](references/component-guidelines.md#safe-areas-and-fixed-controls) across screens. Use the [shared background circles](references/agreed-ride-search-design.md#background-watermarks) on every app screen. Follow the [agreed ride search design](references/agreed-ride-search-design.md) for Explore controls and cards and the orange section accents and white reading surfaces on Ride Details. Keep the established semantic color meanings and accessible states.

## Choose the workflow

- **Existing page or component.** Read [Existing page redesign](references/existing-page-redesign.md) to examine the implementation, inventory information, diagnose visual problems, and choose a revised layout. Apply the same workflow to UI reviews and focused accessibility or responsiveness improvements, at the requested scope.
- **New screen.** Read [New page design](references/new-page-design.md) to define the user goal, data, interactions, and states before implementation.
- **Figma implementation.** Use the workflow for the target screen and read [Approved Figma designs](references/figma-designs.md) to retrieve and translate the matching frame. If a frame is unavailable, use the documented Fresh Mobility system and report the limitation.
- **Theme, layout, and component decisions.** Use [Fresh Mobility colors](references/color-system.md) for theme changes and [Component guidelines](references/component-guidelines.md) for typography, icons, spacing, visual patterns, and screen states.
- **Implementation and integration.** Read [Frontend architecture](references/frontend-architecture.md) before changing components, routes, data, or interactions. Reuse the existing native components, hooks, and API integrations. Keep production content data-driven.
- **Verification.** Use the [UI review checklist](references/ui-review-checklist.md) after implementation or during a quality review. Report any limits on visual verification or Figma access.

Implement requested edits in the relevant screen and preserve its route, required information, and functionality. Keep review-only or planning requests read-only. Offer distinct layouts when alternatives are requested. When the user requests a single implementation, choose the layout that best solves the screen’s usability needs.
