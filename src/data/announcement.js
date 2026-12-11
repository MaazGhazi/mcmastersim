/**
 * The "what's new" card everyone sees when they join. It stays up for this release: with the next push, write the next
 * one here, or set it to null for none. With `into`, the building its buttons lead to (a key of Game.interiors), give
 * `how` and `howTouch` (the way there); without it, the button goes to the title screen.
 */
const ALSO = 'Also new: the lab in MDCL, Shelby’s on Main Street West, and walking on phones works again.';
export const ANNOUNCEMENT = {
  head: 'New',
  title: 'Play with a friend',
  text: 'There’s a button for it on the title screen. It gives you a link to your own campus: send it to a friend and they’ll start right next to you.',
  how: ALSO,
  go: 'Get my link',
};
