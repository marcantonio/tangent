# Tangent prototype plan

## Goal

Let users branch from any point in a chat, explore a side question as far as they want,
and pick up exactly where they left off.

Each branch should read as a coherent conversation. A map of all the branches should make
it easy to see how questions relate and retrace how a conclusion was reached. Users choose
whether to merge a side discussion into another branch as a summary or with full context.

## Example

While designing Tangent, open separate branches for the interface, platform, and provider
support. In Interface, decide on one tab per branch with a map beside it. Choose to
merge Interface into Platform. Review the summary in the Platform draft, add a question
about how the decision affects the technology choice, and send. The model gets the
summary and a source link. If it needs more detail, it can ask for permission to read
the original discussion.

## Linux requirements

- **Navigation.** Put browser-style branch tabs on the left and the map on the right. Show
  where branches diverge and highlight the active branch. Selecting a branch opens or
  focuses its tab. Closing a tab leaves the branch intact.
- **Branching.** Start each chat with a root branch. Let users branch from any message
  or highlighted passage, including one in inherited history. The branch where the
  message first appeared is the parent. Open a new tab, focus the draft, and quote
  any highlighted passage there. Wait for the user to send it.
- **Context.** By default, the new branch inherits the full conversation through the
  selected message, including the entire message that contains a highlighted passage.
  Show this history above a divider. Give the model the history and a source link.
  Later messages in the parent stay there unless the user brings them in.
- **Navigation between branches.** Preserve the original reading position and link
  both ways to the exact branch point. After following a source link, users can
  return to their previous reading position with Back.
- **Map.** Use solid lines for parent relationships and dotted arrows from the
  source to the destination for merges. Both branches can continue independently.
  [Merges leave the branch tree intact.](adr/0001-merge-links-and-branch-ancestry.md)
- **Source links.** The model can request more context through a source link. Ask
  the user for permission before giving the model any additional context.
- **Persistence.** Start chats in Tangent. Save them locally and restore branches, links, and
  the map after restart.

### Merging branches

For the prototype, both branches must belong to the same chat. Users can merge in
either direction. Each merge captures the source discussion at one point in time.

1. **Prepare.** Add a separate merge block to the destination draft. Preserve any
   text the user has already written. By default, the block contains an editable
   summary and a source link.
2. **Review.** Let the user revise the summary, switch to full context, or cancel
   the merge. Canceling removes only the merge block.
3. **Send.** When the user sends the message, add the merge to the destination
   conversation and draw the dotted arrow on the map. The source link opens the
   discussion as it stood at the time of the merge. Later messages leave earlier
   merges unchanged.

Exclude shared history from the merge in both modes. The model can use shared
history to understand the discussion when writing a summary.

Repeat merges in the same direction are incremental by default. If Interface had
20 messages after the branch point when the user merged it into Platform and now
has 35, summarize messages 21 through 35. Let the user include the entire discussion
again. Merging Platform back into Interface is a separate direction.

## Build order for Codex

1. Build the tabs, branching, and map in Electron and TypeScript on Linux. With a sample
   conversation, find a side discussion, trace it to its source, and resume reading where
   you left off.
2. Add drafts, merging, and storage. Run the example with a test provider that records
   requests. Test an edited summary, full context, and cancellation. Check that the
   destination receives shared history only once. After a summary merge, verify
   that the model gets additional source messages only with approval. Try the
   [repeat merge example](#merging-branches) and merge in the reverse direction.
   Restart Tangent and verify that each source link still opens the discussion at
   the original point and the map shows the correct direction for each merge.
3. Repeat with live chat. Configure [ChatGPT plan access](https://developers.openai.com/siwc/token-sharing-open-source) through the Responses API and run
   [Claude Code](https://code.claude.com/docs/en/legal-and-compliance) unmodified in the
   background with its own sign-in. Offer both connections and API keys in Settings. Paid
   or remotely hosted versions need OpenAI approval for ChatGPT plan access.

If the Linux trial is promising, try macOS next, then Windows. Defer side-by-side
views. Revisit merges between separate chats after the prototype.
