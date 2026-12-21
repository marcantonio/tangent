# Source permissions and settings

A reader can decide whether to share a linked discussion and check the requests sent to the local demo.

## Sub-features

- `source-consent` distinguishes decline from approval.
- `request-viewer` opens and dismisses the demo history.
- `settings-appearance` checks live desktop theme changes, fixed overrides and the saved choice.
- `settings-key` checks persistence of a dummy key without contacting a provider.

## How to get to it (user POV)

Send **show source** in Platform. Open Settings from the rail, Ctrl+, or the connection picker below the draft. Use **Appearance** to select **Light**, **Dark**, or **System**. Choose **View demo requests** in Local demo or select **OpenAI API** to check key storage.

## Driving it with Playwright

Run `npm run smoke -- --proof`. Appearance starts on the first launch. The consent checks require the edited Navigation summary in Platform.

- **Appearance.** Open **Settings** with **System** selected. Use `page.emulateMedia` to switch from light to dark. Select **Light**, stage OpenAI, then select **Dark** with a light desktop. Compare captures 01 and 01-dark. Escape keeps Local demo and the dark theme. After **Use Local demo** and a restart, capture 11 should still be dark. Return to **System** and confirm the light desktop takes effect.
- **Decline.** Run `await submit("show source")`. Capture 08 shows the preview. Click **Decline**. No extra request should appear and the chat request must exclude the source reply.
- **Approve.** Repeat and click **Share source**. The follow-up in `requests-1.json` must include **Jump to the exact passage**.
- **Inspect.** After the reverse merge click **Settings** and **View demo requests**. Capture 10 shows the latest request. Press Escape to return to visible Settings, then Escape to dismiss. Reopen with `Control+,` and dismiss.
- **Check storage.** Click `page.getByTitle("Choose connection")`, choose `openai` in **Connection**, fill **Paste API key** with the synthetic key and click **Save key**. Dismiss without switching providers. After restart a secure backend restores the key and the driver removes it through Settings. A session-only backend must forget it. The key must be absent from the chat file.

## Gotchas

The demo command requires a source link. Its history resets on restart. A session-only pass leaves encrypted keyring behavior unverified. Do not enter real credentials in a trace.
