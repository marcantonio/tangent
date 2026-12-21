# Chats and persistence

A writer can recover an unsent draft after quitting and start a separate conversation with its own history.

## Sub-features

- `chat-restart` restores a draft and previous messages.
- `chat-create` opens the new chat form and checks isolation.
- `chat-switch` returns to each chat's active branch.

## How to get to it (user POV)

Quit and reopen Tangent. Use the pencil, Ctrl+N or **Switch chat** followed by **New chat**. Click the chat title to switch conversations.

## Driving it with Playwright

Preconditions: Navigation is active after the reverse merge. Run `npm run smoke -- --proof`.

- **Restart.** Type **Draft kept after restart** in `input()`. Close the app immediately. Check the saved Navigation draft and edited Platform merge in `saved-chat.json`. Capture 11 must show the same draft on the second launch.
- **Create.** Press `Control+n` and cancel. Open **Switch chat**, choose **New chat** and cancel. Click the pencil titled **New chat**, fill **Name** with **Independent** and save.
- **Isolate.** Send **New chat test**. The first request in `requests-2.json` contains only that message. Create a whole-message branch and inspect capture 13.
- **Switch.** Use **Switch chat** to select **Designing Tangent** and confirm Platform returns. Select **Independent** again and check that its map still has two nodes.

## Gotchas

Only the two launches within one proof share a profile. A second proof command intentionally starts fresh. Check the disk snapshot as well as the restored screen.
