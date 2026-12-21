# Keep merge links separate from branch ancestry

The selected message determines the parent of each new branch. A merge preserves
that relationship and adds the context the user chose to send, with a link to the
source. Treating the source as a second parent would leave it unclear whether a
later branch inherits the reviewed summary or the entire source discussion.
