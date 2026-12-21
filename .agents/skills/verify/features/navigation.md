# Tabs and branch map

A reader can reopen a closed branch from the map and resume reading after switching tabs.

## Sub-features

- `map-toggle` hides and restores the map on wide and narrow windows.
- `tab-reopen` reopens a branch from its node.
- `tab-position` preserves the place in the conversation.

## How to get to it (user POV)

Use the upper-right map button or Ctrl+M. Choose a map node or an open tab in the left rail. Close a tab with its X.

## Driving it with Playwright

Preconditions: the first doctor passed. Run `npm run smoke -- --proof` and inspect trace 1.

- **Toggle.** Click `page.getByTitle("Hide branch map")`, press `Control+m` and confirm the hide button returns. At 627 pixels wide click **Show branch map**. Capture 02 shows the drawer.
- **Navigate.** Click `locator(".node").filter({hasText:"Platform"})`. The heading changes to Platform and the conversation has room to read. At desktop width click **Close Interface**, then the Interface map node. The Interface tab returns.
- **Resume.** Hover over `.thread`, scroll up with `page.mouse.wheel(0,-120)`, read its position, then run `await tab("Navigation")` and `await tab("Interface")`. The position must match.

## Gotchas

Map nodes include message counts. Scope the label to the map to avoid clicking an existing tab. A position at the very bottom cannot prove restoration.
