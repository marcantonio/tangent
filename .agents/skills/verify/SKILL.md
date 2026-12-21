---
name: verify
description: "Verify Tangent’s Linux Electron desktop UI with Playwright after changes to chats, branches, the map, merges, source permissions, settings or local persistence. Run the real app in a disposable profile and retain evidence."
---

# Verify Tangent

Read the [feature map](features/README.md) first. Run commands from the Tangent project root, which contains `package.json` and [the Electron driver](../../../tests/smoke.mjs).

## Launch

Use a Linux graphical session and Node.js 24 or newer. Run `npm ci` if dependencies are missing. Run the full verification with one command.

```sh
npm run smoke -- --proof
```

This builds the current checkout, opens Electron through Playwright, runs the doctor and drives the mapped workflows through a restart. Both instances close automatically. A fresh profile seeds **Designing Tangent** in **Local demo**. Wait for `Doctor passed` before trusting the window. No sign-in, server or fixed port is needed.

Use the executable chosen by [electron.mjs](../../../electron.mjs). It prefers the system Electron 43 on Linux and falls back to the npm binary. Set `TANGENT_ELECTRON` only for an explicit binary override. Avoid `npm start` for verification because it normally opens the user's workspace.

## Doctor

If anything looks wrong, run this first.

```sh
npm run smoke -- --doctor
```

This builds and opens a fresh disposable instance, reads its state and closes it without performing a chat action. The same read-only `doctor()` runs inside the proof on each launch. It checks process identity, package version, checkout path, profile ownership, the local `dist/index.html` URL, the demo picker, an editable **Message** field and empty request history. Expect **Interface** and five nodes on first launch. After the scripted restart expect **Navigation** and six nodes. A mismatch fails the run. Inspect the first failing check before changing a selector.

## Drive

The executable [tests/smoke.mjs](../../../tests/smoke.mjs) also runs directly as `./tests/smoke.mjs --proof` after `npm run build`. Use the npm command above for a fresh build. In the driver, `button(name)` matches an exact accessible name, `tab(name)` targets the left rail, and `input()` targets **Message**. Scope duplicate labels to the dialog, article or map. Use the feature recipes to add a missing user path to `drive()` and repeat the proof.

Keep interactions in the UI. Use the bridge only for read-only observations. The production demo provider records requests in memory. Proof mode ignores the live Claude switch and removes both API key environment variables from the child. It enters a synthetic key through Settings and keeps the demo selected. Keep live testing separate and obtain authorization before using an account.

## Evidence

Use the exact directory printed after `Evidence` under `.audit/verify-*`. A successful run exits zero and writes `result.json` after teardown.

- Inspect both Playwright traces for actions and outcomes. Open a trace locally with `node_modules/.bin/playwright-core show-trace` and choose the run's `trace-1.zip` or `trace-2.zip` in the viewer.
- Pair numbered PNGs with their accessibility snapshots. Check the relevant request in `requests-1.json` or `requests-2.json` and the saved branch in `saved-chat.json` against the visible result. The driver checks for demo requests, observed remote renderer origins and main-process fetch entries. This observation covers those channels only.
- Report the command, feature IDs, paths exercised, evidence directory and any untested paths. A screenshot alone cannot prove what was sent. If an assertion fails, keep the trace and failure capture. Report the failed action and unmet precondition.

## Cleanup

The driver closes only its own Electron handles and removes the temporary `TANGENT_DATA_DIR` in `finally`, including on assertion failure. Each run creates a unique profile and evidence directory. A regular instance can stay open. Serialize builds in a shared checkout because they write the same `dist` files.

Check that the profile in `doctor-1.json` is gone and both traces and the numbered captures remain. After a hard interruption, identify the exact child and profile from this run before cleaning up. Never kill Electron by name or remove the evidence directory.
