# Fresh Mobility component guidelines

Use Outfit in weights 400, 600, 700, and 800 across screens. Use the [agreed type scale](agreed-ride-search-design.md#type) for titles, departure times, fares, place names, and labels. Keep text at 11 or larger, leave device font scaling enabled, and let long values wrap.

Use the spacing scale `4, 8, 12, 16, 20, 24, 32`. Use 16–24 horizontal screen padding, 16 card padding, and 12–16 between cards. Aim for card radii of 16–20, input radii of 12–14, and button radii of 12–16. Use a minimum 44 px touch target for every interactive control, with primary actions at least 48 px high. Let layouts grow for text, respect safe areas, and keep scrolling content clear of tab bars and bottom actions. Use lightweight borders and subtle shadows where they help. Use the [shared background circles](agreed-ride-search-design.md#background-watermarks) on every app screen. Follow the agreed Explore treatment for gradient headers, borderless ride cards, and soft detail panels. Keep additional decoration, nesting, and blank space restrained.

Use the existing vector icon library, typically MaterialCommunityIcons or Lucide. Use consistent icons for locations, dates, time, seats, walking, routes, preferences, booking counts, and navigation. Use vector icons in production and give icon-only controls accessible names and explanatory interactions where the intent is unclear. Pair status icons with semantic colors and a label or accessible description.

## Safe areas and fixed controls

- Use the app's existing safe-area context. Use `SafeAreaView` from `react-native-safe-area-context` for content edges and `useSafeAreaInsets` for custom headers, scroll padding, bottom actions, and overlays when those components manage their own insets.
- Keep headers and controls below the status bar or camera cutout and away from lateral insets in landscape. Decorative backgrounds may extend edge to edge without taking touches. Apply each system inset once when the navigator or parent already handles it.
- For an overlay tab bar or a fixed bottom action, reserve enough bottom padding in the scrollable content for the control's occupied height, its offset, and any system inset it does not already include. Keep the final list item and recovery actions reachable. For a bar that participates in layout, use the space the navigator already reserves.
- Keep sheet and dialog actions above the home indicator and reachable when the keyboard opens. Check portrait, landscape, gesture navigation, and large text for overlaps and clipping.

## Action and status styling

Apply the [semantic color mapping](color-system.md#semantic-colors-for-actions-and-values) to buttons, badges, icons, notifications, dialogs, and in-flight feedback. Use green for Confirm, Accept, Approve, and successful states. Use red for destructive Cancel, Reject, Delete, and their negative outcomes. Use amber for pending and caution, teal for ordinary navigation and details, and neutral styling for dismissing a dialog. When confirming a destructive action, keep the final confirmation red. Pair semantic colors with labels and meaningful icons, and preserve disabled and loading feedback.

## Choose patterns by purpose

Use a summary card for the most important information. Use a compact grid or icon-and-value row for related facts, a timeline for the order of events or stops, and segmented controls for closely related views. Use an expandable section for secondary information, a bottom sheet for focused details, and a sticky action bar when the primary action must stay reachable. Use meaningful status badges and empty states. Vary the layout by purpose so sections do not all become white cards with identical headings and vertical rows.

Use icons to shorten repetitive labels when their meaning is clear. For example, a seat icon can accompany a count, a walking icon can accompany a distance, and a snowflake can indicate air-conditioning availability. Keep labels where they distinguish values, such as request and booking counts, or where they help users interpret a detail. Give ambiguous icon-only controls an accessible description and an explanatory interaction when appropriate.

## Explore

Follow the [agreed ride search and results design](agreed-ride-search-design.md#ride-search-and-results) for the expanded search, edit-only collapsed header, Filters header, filter chips, card order, and search-header animation. Keep the original navigation, state, and data behavior.

- Use teal for Search rides, Change search, and View details. Use orange for the swap button, fare tag, seat-count highlight, and destination marker.
- Keep the Available rides header, result count, and Filters action in empty results. Show a white empty state with a meaningful icon, a short explanation, and the existing recovery action.
- Keep decision-critical ride information visible even when it increases card height. Render the actual backend values and show driver verification only when supported.

### Ride preference icons

Show food, pets, music, smoking, and luggage as Lucide glyphs without visible preference words. Circle the preference icons and keep route, activity, and View details icons plain. Keep one row where space permits and wrap on narrow screens. Use green for allowed, dark amber with a question mark for conditional, red with a prohibition symbol for restricted, and gray for neutral. Use a crossed-out cigarette when smoking is prohibited. Announce each preference and its actual value in the accessible card label.

### Request and booking counts

Separate the activity row from the details above with a horizontal divider. Keep request and booking counts side by side with a vertical divider, a plain teal request icon, a plain green booking icon, and charcoal labels. Handle singular and plural labels and allow wrapping at larger font sizes.

## Loading, empty, and error states

Keep the page shell visible while loading. Reuse shape-matched skeletons with accessible loading feedback for lists or cards, including three placeholders for Explore where appropriate. Hide decorative skeletons from assistive technology, stop shimmer loops on unmount, and respect reduced motion where supported. Use a distinct empty or error explanation and keep existing recovery actions such as changing a search, clearing filters, or retrying.

## Other pages

Apply the palette, type, spacing, icons, and component patterns across auth, role dashboards, ride publishing and details, bookings, My Rides, notifications, vehicles, profile, reviews, settings, dialogs, and bottom sheets. Adapt each layout to its task. Preserve flows such as route maps, booking history, bottom actions, destructive confirmations, and in-flight button feedback wherever they exist.
