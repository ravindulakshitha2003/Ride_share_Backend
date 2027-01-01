# Agreed ride search design

Apply the shared palette, typography, background watermarks, and safe-area rules across screens. Use the approved layout, ride cards, and car animation on Explore.

## Shared visual style

| Element | Appearance |
| --- | --- |
| Primary teal `#167D8D` | Buttons, selected filters, and departure time |
| Orange accent `#FFB45B` | Swap button, fare tag, seat-count highlight, and destination marker |
| Header gradient | Teal `#167D8D` to deep teal `#0F4F6E` with white text |
| Canvas | White `#FFFFFF` with light gray `#E5E7EB` separators when needed |
| Explore ride cards | Borderless near-white surface with a soft teal-to-white-to-warm wash and a restrained shadow |
| Text | Charcoal `#202D32` and secondary `#52636A` |

Use white as the base surface and dark text on orange. Use localized translucent teal and orange washes for the Explore card, its detail panel, and its value chips. Keep decorative color away from text that would lose contrast. Use orange to highlight the listed controls and values. Give pending booking states an explicit visible text label, and preserve the [semantic color meanings](color-system.md#semantic-colors-for-actions-and-values) for status and feedback. Use the semantic treatment for a separately labeled availability or full status.

### Background watermarks

Reuse the shared `BackgroundCircles` component from `components/ride/rideDesign.js` behind the content on every app screen. Each screen gets one pair of 180 px circles. Reuse an existing background from the screen shell when it already renders the pair. Keep the circles decorative, out of the accessibility tree, and transparent to touches.

| Circle | Color and opacity | Position |
| --- | --- | --- |
| Top right | Orange `#FFB45B`, 80% | Top `-90`, right `-60` |
| Lower left | Teal `#167D8D`, 80% | Top `69%`, left `-120` |

Place the circles on the white screen canvas behind the safe-area content, outside the scroll container so they stay fixed. Keep cards and controls readable and use solid surfaces for tab bars and fixed footers. Use the same background when a screen shows loading, empty, or error content.

### Type

Use Outfit in weights 400, 600, 700, and 800. Use 19 for titles, 19 for departure time, 15 for fares, 13 for place names, and 12 for labels. Keep every font size at 11 or larger and leave system font scaling enabled. Allow text and layouts to grow for larger type and long values.

## Ride search and results

- **Search.** Show a gradient header with the animated car. Follow with origin with a teal left bar, the orange swap button, destination with an orange left bar, date, passengers, and a teal Search rides button.
- **Results.** When the search is collapsed after submission, keep only the Edit search control above the gradient Available rides header. The collapsed results view omits the Explore title and selected-location summary. Show the result count and Filters action in the header, then the filter chips when open and the ride cards. Edit search opens the existing form with all entered values available.
- **Ride cards.** Use a rounded borderless card with a near-white wash. Show departure and a warm fare tag, then origin and destination with plain outline markers. Group distance, pickup walk, stops, driver, seats, and preferences in a soft teal detail panel. Use compact chips for trip distance, pickup walk, and stops. Keep View details as a teal action.
- **Ride preferences.** Use one consistent Lucide outline family. Circle only the preference icons, with green for allowed, dark amber with a question mark for ask first, red with a restriction symbol for prohibited, and gray for neutral. Show a crossed-out cigarette for prohibited smoking. Keep preference words in the screen-reader description.
- **Activity counts.** Add a horizontal divider above the row. Keep requests and bookings side by side with a vertical divider, a plain teal request icon, and a plain green booking icon. Allow labels to wrap at larger font sizes. Leave the route markers and View details arrow without rings.

### Search header motion

Use Reanimated to move one car along a dashed road in the search header. Animate for four seconds in each direction and reverse at the ends. Stop the animation when reduced motion is enabled and cancel the loop when the header unmounts. Keep the road and car decorative.

### Safe areas

Keep the search and results headers below the top inset. Keep the list's final card, recovery control, and View details action reachable above the floating tab bar and bottom system inset. Let the background extend to the edges. Follow the shared [safe-area rules](component-guidelines.md#safe-areas-and-fixed-controls) for scroll padding, lateral insets, and fixed controls.

## Ride Details

- Use the shared background circles. Keep the header background clear where the upper circle shows through. Preserve the top and lateral safe-area insets, and keep the booking footer clear of the bottom inset.
- Use a soft teal-to-white departure gradient with dark text and a light orange-to-white wash behind the meeting points. Use spacing to separate the route, driver, vehicle, and preference information on white surfaces. Put the orange per-seat fare tile beside availability in the trip summary and keep Continue to booking in the fixed footer. Use orange accents for section icon tiles and the destination marker, with charcoal text on orange.
- Use teal for pickup and navigation, including Continue to booking. Use green, amber, red, and gray for semantic states, with readable labels for verification, availability, and restrictions.
- Keep the fare, departure, route, and seats together. Group pickup, drop-off, the meeting-point map, and the direct-ride status or expandable stop list in one Route and stops card. Use one borderless row per meeting point with a green icon and outline, a green selection indicator, and a thin orange divider between the rows. Use the orange accent for the selected row and icon fill and the active map pin. Use dark amber for meeting-point and stop names. Show supplied preferences clearly and summarize missing preferences once when none are supplied. Put journey estimates, the full route map, and booked passengers under More ride details. Preserve existing map and booking interactions.

### Behavior and accessibility

Preserve existing routes, data, filters, loading, empty and error states. Keep existing recovery actions and accessibility labels. Use touch targets of at least 44 px, preserve readable contrast, and give icons and semantic colors a clear visible label or accessible description. Keep filter selection, rider preferences, and ride status understandable through text or icons as well as color.
