# Redesign an existing Share-Ride page

## 1. Understand the implementation

Read the complete screen and trace its imported components, styles, theme, hooks, Context providers, API functions, and navigation parameters. Identify the screen’s purpose and primary user goal. Check all relevant interactions, conditional sections, dialogs, and bottom sheets. Note how driver and passenger roles affect visibility or actions and how initial, loading, empty, error, disabled, and refreshing states work.

## 2. Inventory information and actions

For each displayed field or action, note its source, priority, display condition, and interaction. Decide which information needs visible text, which can use an accessible icon, and what can be grouped. Preserve useful content, existing authorization boundaries, and decision-critical information. Resolve missing or ambiguous values against the existing data contract. Show a clear unavailable state when the application lacks a value.

## 3. Identify usability problems

Look for unclear primary actions, poor hierarchy or contrast, overuse of brand color, heavy borders, oversized cards, repeated headings or data, excessive spacing or scrolling, inconsistent icons, weak grouping, and clipped or overlapping content. Link proposed changes to problems evident in the current screen.

## 4. Redesign around the next action

Order the layout by what users need to understand, decide, and do. Adjust section order, grouping, typography, surfaces, or placement of actions where those changes help. Use [Component guidelines](component-guidelines.md) to select patterns that suit the task. Visual improvements can include a journey timeline, a small stats row, a responsive grid, or a focused expandable section. Keep key information directly visible and move secondary details behind explicit controls only when they remain easy to find.

Use [Approved Figma designs](figma-designs.md) for the target state when a frame exists. Implement the agreed design in the existing route and exercise the flows identified in the inventory using the [UI review checklist](ui-review-checklist.md). For a review-only request, report prioritized findings and examples from the screen.
