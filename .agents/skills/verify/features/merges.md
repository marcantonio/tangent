# Merging discussions

A writer can review what another branch contributes, send a summary, and later bring in new messages in either direction.

## Sub-features

- `merge-review` preserves existing draft text through edits and removal.
- `merge-send` adds the chosen context and map arrow on send.
- `merge-repeat` checks new messages, the reverse direction and the original source after restart.

## How to get to it (user POV)

In the destination choose **Merge** and a source branch. Use **Change merge** or **Remove merge** on a pending block. Send with the arrow or Enter. Open a sent block's source by clicking its heading.

## Driving it with Playwright

Preconditions: Platform has no previous merge from Navigation. Run `npm run smoke -- --proof`.

- **Prepare.** In Platform fill **Message** with **Original draft**. Run `await merge("Navigation")`, which selects **Merge**, **Navigation**, **Add to draft**. Remove the block and verify the draft stays.
- **Review.** Add it again. Click **Change merge**, **Full context**, **Replace merge**. The original discussion appears. Change it back to a summary and fill `draft()` with **Edited summary**. Capture 06 must still have the original arrow count.
- **Send.** Click **Send message**. Capture 07 gains a merge arrow. Inspect the outgoing chat request for the edited text and the absence of **Jump to the exact passage**.
- **Repeat.** After the permission checks, send **Unique addition after the first merge** in Navigation. From Platform run `await merge("Navigation",true)`. Capture 09 includes the new text and excludes the old source reply. Send **Repeat** with Enter. In Navigation merge Platform and send **Reverse**. Check both directions in the saved chat.
- **Revisit.** After restart, click **Summary from Navigation** in Platform. Capture 12 contains the original reply and excludes **Unique addition**.

## Gotchas

Preparing a summary creates a summary request. Inspect the destination's chat request separately. The demo starts with an unrelated merge arrow, so compare the change in count.
