/**
 * The "what's new" card people see when they join and nobody is studying in a library (when people are, the card says
 * who and where instead). It stays up for this release: with the next push, write the next one here, or set it to null
 * for none. With `into`, the building its buttons lead to (a key of Game.interiors), or `at: 'concert'` for the stage
 * on BSB Field; give `how` and `howTouch` (the way there); with neither, the button goes to the title screen.
 */
export const ANNOUNCEMENT = {
  head: 'Lock in',
  title: 'Study in Thode, Mills or HSL',
  text: 'Walk into any of the libraries, grab a free seat, press E and start a focus timer. Everyone in there sees you studying, and you can join someone else’s timer.',
  into: 't',
  how: 'Mills and the Health Sciences Library are open too: walk in through their doors. You’ll get a heads-up here when people are studying.',
  howTouch: 'Mills and the Health Sciences Library are open too: walk in through their doors. You’ll get a heads-up here when people are studying.',
};
