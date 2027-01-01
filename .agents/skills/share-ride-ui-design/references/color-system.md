# Fresh Mobility colors

Use the [agreed visual style](agreed-ride-search-design.md#shared-visual-style) across screens. Use white as the base for canvases and cards, light gray dividers, and color for actions, clearly identified highlights, and semantic feedback. Explore adds the approved near-white card wash and tinted detail panel.

| Token | Value | Use |
| --- | --- | --- |
| `primary` | `#167D8D` | Buttons, selected filters, departure time, and active navigation |
| `primaryDark` | `#0F4F6E` | Deep teal endpoint for header gradients |
| `accent` | `#FFB45B` | Swap button, fare tag, seat-count highlight, and destination marker |
| `secondary` | `#FFFFFF` | White surfaces for secondary controls |
| `background` | `#FFFFFF` | Application canvas |
| `surface` | `#FFFFFF` | Cards, navigation, and content surfaces |
| `textPrimary` | `#202D32` | Headings, primary text, and text on orange |
| `textSecondary` | `#52636A` | Secondary text and labels |
| `subtleSurface` | `#FFFFFF` | White groups separated by light gray borders |
| `border` | `#E5E7EB` | Decorative outlines and dividers |
| `success` | `#16835D` | Confirm, accept, approve, complete, and successful values |
| `danger` | `#DC3545` | Reject, cancel a ride or booking, delete, remove, restricted values, and errors |
| `warning` | `#FFB45B` | Pending and conditional states |
| `warningForeground` | `#844C13` | Readable amber text and icons on white |
| `disabled` | `#CBD5D8` | Disabled controls |
| `successSurface`, `warningSurface`, `dangerSurface` | `#FFFFFF` | White feedback surfaces with their corresponding semantic foregrounds, icons, and labels |

Use teal-to-deep-teal headers with white text. Explore ride cards are borderless. Reuse the approved teal and orange background circles on every app screen. Keep Explore card washes within its approved treatment. On Ride Details, use a soft teal-to-white departure gradient with charcoal text and a light orange-to-white wash behind the meeting points. Use orange accents for section icons, the route summary destination marker, and the per-seat fare tile beside availability. Use charcoal text on orange surfaces. In Route and stops, use green icons and outlines for meeting points and a green radio indicator for selection. Use orange for the active meeting point fill and map pin and the divider between the meeting points. Use dark amber for meeting-point and stop names. Use white surfaces for the main content and teal for pickup and navigation. The background circles are decorative. Use a visible label for pending booking states and a recognizable symbol with accessible text for conditional preference icons.

## Semantic colors for actions and values

Choose color from the meaning of each actual action, status, or displayed value. Semantic color takes priority over generic primary-action styling and decorative palette proportions.

| Meaning | Action examples | Status or value examples | Color |
| --- | --- | --- | --- |
| Positive confirmation | Confirm booking, Accept request, Approve, Complete ride | Confirmed, Accepted, Completed, Verified, Available, Allowed, Success | Green (`success`, `successSurface`) |
| Destructive or negative | Cancel booking or ride, Reject request, Delete, Remove | Cancelled, Rejected, Failed, Blocked, Restricted, Error | Red (`danger`, `dangerSurface`) |
| Pending or caution | Acknowledge a warning, Resolve an issue | Pending, Waiting, Conditional, Attention required | Amber (`warningForeground`, `warningSurface`) |
| Navigation or information | View details, Review request, Edit, Open map | Informational updates, active navigation | Teal (`primary`, `subtleSurface`) |
| Neutral or unavailable | Back, Close, Dismiss dialog, Keep booking | Unknown, Not applicable, Disabled | Neutral (`textSecondary`, `subtleSurface`, `disabled`) |

A Cancel button that dismisses an unsubmitted dialog without changing application data is a neutral action. A Cancel button that actually cancels a booking, ride, request, or other persisted operation is destructive and uses red. A final confirmation of a destructive operation also uses red, even when its label is Confirm.

Use green or red fills for prominent semantic actions when they meet contrast requirements. Use labeled semantic foregrounds, icons, and matching outlines on white for secondary actions and status badges. Keep positive, pending, and negative states distinguishable when they appear together. Ordinary primary actions such as Search rides use teal.

## Theme integration

- Inspect the frontend's theme and its consumers. Use one canonical source for Fresh Mobility. Update the existing centralized module when suitable, or create or update `theme/newcolors.js` when that fits the project and provides a single source for the approved palette. Avoid copying the same palette into multiple modules.
- Import colors into every screen and reusable component. Keep literal color values in the theme and derive translucent colors from tokens with the existing `withAlpha` helper where appropriate.
- Replace outdated navy styling in the screen being updated. Preserve unrelated consumers during a scoped restyle. Check compatibility before changing the meaning of shared keys, including any existing consumers that expect `secondary` or a semantic surface to be tinted.

## Contrast and semantic feedback

- Use white on header gradients and teal, green, or red fills when the actual combination meets WCAG AA. Use charcoal on orange and dark semantic foregrounds on white. Use icons and accessible labels or descriptions to convey semantic states alongside color.
- Target WCAG AA. Check at least 4.5:1 for normal text and 3:1 for large text and meaningful graphical controls. Verify the actual combinations in pressed, focused, and selected states.
- Use darker centralized foreground tokens where a semantic foreground needs more contrast, especially amber icons and labels on white. Treat subtle borders as decoration unless they meet the contrast needed to identify the control or its focus state.
