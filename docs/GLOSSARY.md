# Tangent

Tangent lets people explore side questions in a conversation and return to where they left off.

## Language

**Chat**

A conversation made up of a tree of **Branches**.

**Branch**

One path through a **Chat**. Each **Branch** after the first starts at a **Branch point** in its parent.

**Root branch**

The first **Branch** in a **Chat** and the only one without a parent.

**Tab**

An open view of a **Branch**. Closing a **Tab** leaves the **Branch** intact.

**Message**

A single contribution to a **Branch** by the user or the model. A question and its reply count as two **Messages**.

_Avoid_ "turn", which can also mean a question and its reply together.

**Branch point**

The **Message** where a new **Branch** begins. The **Branch** where that **Message** first appeared is the parent, even when the reader selects it in **Inherited history**.

**Inherited history**

The conversation along the path from the **Root branch** through the entire **Message** at the **Branch point**. Later **Messages** in the parent stay outside this history.

**Passage**

Text a reader highlights within a **Message** to mark the focus of a new **Branch**.

**Draft**

An editable, unsent **Message** in a **Branch**. A **Draft** can contain a quoted **Passage**.

**Shared history**

The sequence of **Messages** two **Branches** have in common before their paths diverge.

**Merge block**

The editable part of a destination **Draft** that holds the proposed **Merge** and its **Source link**. It stays separate from the user's own text.

**Merge**

Context sent from one **Branch** to another in a **Message**. A **Merge** includes a summary by default, with the option to share full context.

**Incremental merge**

A **Merge** covering only the new **Messages** in the source **Branch** since the last **Merge** into the same destination.

**Source link**

A reference to the original **Branch**, **Message**, or **Passage**. For a **Merge**, the link opens the source discussion as it stood at the time of the **Merge**.

**Reading position**

The place where a reader left off in a **Branch**. After following a **Source link**, the reader can return to that place with Back.
