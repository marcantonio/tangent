# Branches and source jumps

A reader can start a branch from selected text or a whole message and return to its source.

## Sub-features

- `branch-passage` quotes a selection without sending it.
- `branch-back` visits the source and returns to the draft.
- `prompt-resubmit` replays a sent prompt with its original history, keeping the draft intact.
- `branch-message` creates a child from a complete reply.

## How to get to it (user POV)

Highlight text in a reply and choose **Branch selection**, or choose **Branch** beneath a message. Choose **Resubmit** below a prompt to request a new reply. Follow **Branched from** and use **Back** or Alt+Left.

## Driving it with Playwright

Preconditions: Interface contains the layout reply followed by the crowded-map question. Run `npm run smoke -- --proof`.

- **Select.** Locate `.body strong` with text **On the left**. Drag across its measured bounding box. Click `button("Branch selection")`. Captures 03 and 04 should show the selection and the quoted draft. The request count stays zero.
- **Trace.** Click `.divider button`. Capture 05 shows Interface with the original passage highlighted. Click **Back**, repeat the jump, then press `Alt+ArrowLeft`. Both routes restore the quote.
- **Send.** Append **Explain this idea** and press Enter. In the first chat request, find **On the right** from the same reply. The later **What if the map gets crowded?** must be absent.
- **Whole message.** In the independent chat from trace 2, click the last `page.getByTitle("Branch from this message")`. Capture 13 must show two nodes.
- **Resubmit an earlier prompt.** Return to Platform after restart. Type a draft and click **Resubmit** under **Original draft**. Capture 14 shows the reply in a new branch. Compare the two demo requests containing the edited summary in `requests-1.json` and `requests-2.json`. The messages must match through the selected prompt. Switch back to Platform and check the draft and all original messages.
- **Retry in place.** In Independent, branch from the first user prompt and type a draft. Press Enter on **Resubmit**. Capture 15 shows one prompt and one answer in that branch. Confirm the draft remains and no extra branch was created.

## Gotchas

Keep the selection within one message. Fixed screen coordinates can hit a different line after a font or window-size change.
