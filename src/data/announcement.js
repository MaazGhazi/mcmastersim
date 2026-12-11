/**
 * The "what's new" card everyone sees when they join. It stays up for this release: with the next push, write the next
 * one here, or set it to null for none. With `into`, the building its buttons lead to (a key of Game.interiors), or
 * `at: 'concert'` for the stage on BSB Field; give `how` and `howTouch` (the way there); with neither, the button goes
 * to the title screen.
 */
export const ANNOUNCEMENT = {
  head: 'Live now',
  title: 'DJ Mingz on BSB Field',
  text: 'There’s a stage on BSB Field and the crowd is going. Get in there and press E to dance (press it again to switch up your moves).',
  at: 'concert',
  how: 'Also new: walk-in Mills and Health Sciences libraries with focus timers, and a heads-up when people are studying.',
  howTouch: 'Also new: walk-in Mills and Health Sciences libraries with focus timers, and a heads-up when people are studying.',
};
