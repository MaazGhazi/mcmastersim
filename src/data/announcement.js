/**
 * The "what's new" card everyone sees when they join. It stays up for this release: with the next push, write the next
 * one here, or set it to null for none. `into` is the building its buttons lead to (a key of Game.interiors).
 */
const WAY = 'How to get there: from University Hall, head southeast for about 250 m. It’s the building with the big curved glass corner. Go to the doors beside the glass and ';
export const ANNOUNCEMENT = {
  into: 'm',
  head: 'New',
  title: 'MDCL is open, and so is the lab!',
  text: 'Put on a lab coat, do a titration, get marked out of 12. Please don’t blow it up. Also new: Shelby’s, off campus on Main Street West.',
  how: `${WAY}press E.`,
  howTouch: `${WAY}tap Use.`,
};
