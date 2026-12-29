// Page translators and some extensions wrap or replace text nodes in React's
// DOM. React then calls removeChild/insertBefore on a node that has moved, the
// browser throws NotFoundError and the whole tool unmounts (facebook/react#11538).
// Here the node is found where it went instead. Imported first in index.js.
// shortcut: a text node the translator discarded leaves its translated copy on
// screen beside the new text; upgrade by wrapping that text in its own <span>.
const { removeChild, insertBefore } = Node.prototype;

Node.prototype.removeChild = function (child) {
  if (!(child instanceof Node) || child.parentNode === this) return removeChild.call(this, child);
  if (child.parentNode) removeChild.call(child.parentNode, child);
  return child;
};

Node.prototype.insertBefore = function (node, ref) {
  let at = ref;
  while (at instanceof Node && at.parentNode !== this) at = at.parentNode;
  return insertBefore.call(this, node, at);
};
