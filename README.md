# Tangent

A Linux desktop chat app for exploring side questions and bringing decisions back into a conversation.

## Run locally

Use Node.js 24 or newer and npm. Run `npm ci` on a fresh checkout, then `npm start`. The launcher uses Electron 43 from `/usr/lib/electron43` when available and falls back to the npm package. Set `TANGENT_ELECTRON` to select another Electron 43 binary.

The first run opens **Designing Tangent** in **Local demo**. Replies are scripted and summaries use excerpts. No sign-in is required.

In **Settings → Appearance**, choose **Light**, **Dark**, or **System**. System follows your desktop theme and is the default. Changes apply immediately across chats and persist after you quit.

## Try a branch and a merge

1. In **Interface**, select a few words in a reply and click **Branch selection**. Or use **Branch** under any message. The new tab includes the conversation through that message. Review the quote and send a follow-up.
2. Click the branch title to rename it. Follow **Branched from** to the original passage. Use **Back** to return. Close a tab and click its node on the map to reopen it.
3. In **Platform**, start a draft. Click **Merge**, choose your new branch, and click **Add to draft**. Edit the summary or use **Change merge** to switch to full context. Sending commits the merge. A repeat merge starts after the last source message you included.
4. In the demo, send `show source`. Review the exact discussion before sharing it. Declining keeps the additional context out of the conversation. Open **Settings** and choose **View demo requests** to inspect this session's demo requests.
5. Quit and reopen the app. The branch tree, drafts, messages, and source links persist locally.

Use the pencil in the upper left to start a new chat. The chat name opens the chat switcher. In a narrow window, the upper-right button opens the map. Drag the map to pan and scroll to zoom. Keyboard shortcuts include Ctrl+N for a chat, Ctrl+M for the map, Ctrl+, for settings, and Alt+Left for Back.

## Resubmit a prompt

Click **Resubmit** under a sent prompt to send it again using the current connection and model. Tangent includes the conversation through that prompt, including any merge you sent with it. Later messages and unsent drafts stay out of the request.

If the conversation continued, the new reply opens in a branch. Switch back to the original tab to compare answers or resume your draft. If the prompt is still waiting for an answer after a failure or restart, Tangent retries it in place.

## Live connections

Choose a connection in **Settings** and confirm it with **Use**. The choice applies across chats. Sending a message shares the active conversation history with that connection. Preparing a summary sends the selected source messages to the connection **before** the merge is sent. Full context uses the source text directly.

- **Claude Code** uses the installed CLI. Run `claude auth login` in a terminal, then check the connection in Settings. Tangent starts the CLI in a temporary directory with tools and session persistence disabled.
- **ChatGPT** uses [browser sign-in and ChatGPT plan access](https://developers.openai.com/siwc/token-sharing-open-source). Choose an account and an available model. Sign out or manage usage from Settings.
- **OpenAI API** and **Anthropic API** accept keys in Settings or via `OPENAI_API_KEY` and `ANTHROPIC_API_KEY`. A saved key takes priority over the environment. API usage can incur charges.

The workspace is a plaintext file named `workspace.json` in Electron's user data directory, normally `~/.config/Tangent`. Set `TANGENT_DATA_DIR` for an isolated profile. Keys and ChatGPT credentials use separate encrypted storage when Electron has a secure Linux keyring. Otherwise they stay in memory for the current session. Claude Code manages its own login.

## Verify

- `npm run check` checks TypeScript.
- `npm test` runs domain, storage, and offline provider tests.
- `npm run smoke` opens Electron on a graphical display with a temporary profile and tests the demo through a restart. It leaves the regular workspace alone.
- `TANGENT_LIVE_CLAUDE=1 npm run smoke` adds a single synthetic prompt using the local Claude Code account.

See the [prototype plan](docs/prototpye.md), [glossary](docs/GLOSSARY.md), and [merge decision](docs/adr/0001-merge-links-and-branch-ancestry.md).
