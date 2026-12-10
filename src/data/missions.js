// Missions. Targets use the passport's target format (see passport.js), plus:
//   { share: true }   any Hamilton Bike Share station (step is done once you're riding)
//   { bench: true }   any bench (step is done once you're sitting)
// A step may also say:
//   need: 'bike' | 'foot'    how you have to arrive
//   time: seconds | 'auto'   a time limit for that step ('auto': a jog there, plus a little slack)
//   hold: seconds            stay at the target this long

/** Story missions: a short run of errands from a student's day. */
export const STORY = [
  {
    id: 'late-for-830',
    title: 'Late for an 8:30',
    code: '8:30',
    blurb: 'You slept through two alarms. Cut across campus and get to your lecture in MDCL before the prof starts.',
    steps: [
      { text: 'Cut across campus past the Senator McMaster statue', target: { art: 'Senator William McMaster', r: 14 } },
      { text: 'Get to your lecture in MDCL before it starts', target: { building: 'Michael G. DeGroote Centre for Learning and Discovery' }, time: 'auto' },
    ],
    done: 'Made it, and the prof was still fighting with the projector.',
  },
  {
    id: 'welcome-week',
    title: 'Welcome Week',
    code: 'WW',
    blurb: 'First day on campus. Find your feet: the arch, the Student Centre, the Welcome Week crowd on BSB Field, then home to your residence.',
    steps: [
      { text: 'Walk through the arch at University Hall', target: { building: 'University Hall' } },
      { text: 'Check out the Student Centre', target: { building: 'McMaster University Student Centre' } },
      { text: 'Join the Welcome Week crowd on BSB Field', target: { place: 'BSB Field' } },
      { text: 'Find your room in the Peter George Centre', target: { building: 'Peter George Centre for Living and Learning' } },
    ],
    done: 'Welcome to Mac. You already know more of campus than most first-years.',
  },
  {
    id: 'exam-season',
    title: 'Exam Season',
    code: 'EXAM',
    blurb: 'Every study spot is full. Library-hop until you find a seat, then take a well-earned break on a bench.',
    steps: [
      { text: 'Try Mills Library', target: { building: 'Mills Memorial Library' } },
      { text: 'Mills is packed. Try Thode instead', target: { building: 'H.G. Thode Library of Science & Engineering' } },
      { text: 'Thode is full too. Try the study space in MDCL', target: { building: 'Michael G. DeGroote Centre for Learning and Discovery' } },
      { text: 'Found a seat. Now take a break on a bench outside', target: { bench: true } },
    ],
    done: 'Three libraries and one bench later, you’re ready to study. Probably.',
  },
  {
    id: 'game-day',
    title: 'Game Day',
    code: 'GO MAC',
    blurb: 'The Marauders are at home. Grab a Willy Dog, head to Ron Joyce Stadium, and run a victory lap after the win.',
    steps: [
      { text: 'Grab a Willy Dog for the game', target: { poi: 'Willy Dog', r: 14 } },
      { text: 'Get to Ron Joyce Stadium before kickoff', target: { place: 'Ron Joyce Stadium' }, time: 'auto' },
      { text: 'They won! Run onto the Mona Campbell track', target: { place: 'Mona Campbell Outdoor Track' } },
    ],
    done: 'Marauders win, and you were there for it.',
  },
  {
    id: 'bike-commute',
    title: 'Two-Wheel Commute',
    code: 'BIKE',
    blurb: 'Take a Hamilton Bike Share bike out to Sassafras Point on Cootes Paradise.',
    steps: [
      { text: 'Take a bike from a Hamilton Bike Share station (E at the rack)', target: { share: true } },
      { text: 'Ride out to Sassafras Point', target: { poi: 'Sassafras Point', r: 45 }, need: 'bike' },
    ],
    done: 'Best view of the marsh, and you didn’t walk a step of it.',
  },
  {
    id: 'science-tour',
    title: 'Science Open House',
    code: 'SCI',
    blurb: 'Show a visiting high-schooler the science side of campus: the reactor, the accelerator and the greenhouse.',
    steps: [
      { text: 'Start at the McMaster Nuclear Reactor', target: { building: 'McMaster Nuclear Reactor' } },
      { text: 'Next, the Tandem Accelerator Building', target: { building: 'Tandem Accelerator Building' } },
      { text: 'Finish at the Biology Greenhouse', target: { building: 'Biology Greenhouse' } },
    ],
    done: 'They’re applying to Mac Science. Your work here is done.',
  },
  {
    id: 'westdale-night',
    title: 'Night Out in Westdale',
    code: 'WSTDL',
    blurb: 'Catch a movie at the Westdale, grab food after, then get back to campus.',
    steps: [
      { text: 'Walk to the Westdale Theatre', target: { poi: 'Westdale Theatre', r: 22 } },
      { text: 'Grab a late bite at Paisley Coffeehouse', target: { poi: 'Paisley Coffeehouse & Eatery', r: 16 } },
      { text: 'Head back to campus: the Student Centre', target: { building: 'McMaster University Student Centre' } },
    ],
    done: 'Good movie, good food, and home before your roommate noticed.',
  },
];

/** Races: start to finish against the clock. Medal times come from the straight-line distance. */
export const RACES = [
  { id: 'arch-to-stadium', title: 'Arch to Stadium', from: { building: 'University Hall' }, to: { place: 'Ron Joyce Stadium' }, blurb: 'From University Hall to Ron Joyce Stadium, on foot.' },
  { id: 'library-dash', title: 'Library Dash', from: { building: 'Mills Memorial Library' }, to: { building: 'H.G. Thode Library of Science & Engineering' }, blurb: 'Mills to Thode before the last study room goes.' },
  { id: 'commons-to-jhe', title: 'Commons to JHE', from: { building: 'Commons Building' }, to: { building: 'John Hodgins Engineering Building' }, blurb: 'Out of the Commons and off to a 9:30 in JHE, end to end of campus.' },
  { id: 'bus-catch', title: 'Catch the Bus', from: { building: 'McMaster University Student Centre' }, to: { poi: 'McMaster University Bus Terminal', r: 30 }, blurb: 'The 51 leaves in a minute. Run.' },
  { id: 'village-run', title: 'Village Run', from: { building: 'L.R. Wilson Hall' }, to: { poi: 'Westdale Theatre', r: 22 }, blurb: 'Out of class and down to Westdale Village before the movie starts.' },
  { id: 'cootes-ride', title: 'Cootes Ride', bike: true, from: { building: 'David Braley Athletic Centre' }, to: { poi: 'Sassafras Point', r: 45 }, blurb: 'A bike race out to Sassafras Point. Starts on a bike.' },
];

/** Scavenger hunts: things scattered on campus paths. No map markers; the tracker only says how far the nearest one is. */
export const HUNTS = [
  { id: 'marauder-flags', title: 'Marauder Flags', item: 'flag', count: 8, seed: 11, blurb: 'Someone planted eight maroon-and-gold flags all over campus. Find them all.', near: ['University Hall', 'John Hodgins Engineering Building', 'David Braley Athletic Centre', 'Mills Memorial Library', 'Burke Science Building', 'Commons Building', 'L.R. Wilson Hall', 'H.G. Thode Library of Science & Engineering', 'Togo Salmon Hall', 'Michael G. DeGroote Centre for Learning and Discovery'] },
  { id: 'lost-and-found', title: 'Lost and Found', item: 'lost', count: 6, seed: 4, blurb: 'Your friend lost their stuff between classes around the Arts Quad. Get it all back.', near: ['University Hall', 'Chester New Hall', 'Togo Salmon Hall', 'Kenneth Taylor Hall', 'Mills Memorial Library', 'Gilmour Hall', 'Hamilton Hall', 'McMaster University Student Centre'], spread: 45, names: ['AirPods case', 'Student card', 'Water bottle', 'Calculator', 'Umbrella', 'Textbook'] },
  { id: 'rubber-ducks', title: 'Rubber Ducks', item: 'duck', count: 6, seed: 7, blurb: 'A box of rubber ducks escaped and waddled all over the south end of campus.', near: ['Commons Building', 'Peter George Centre for Living and Learning', 'David Braley Athletic Centre', 'Ivor Wynne Centre', 'Les Prince Hall', 'Togo Salmon Hall', 'DeGroote School of Business'], spread: 55 },
];

/** Daily missions: three a day from this pool, the same for everyone on a given date. */
export const DAILY_POOL = [
  { kind: 'visit', text: (n) => `Drop by ${n}` },
  { kind: 'spot', text: (n) => `Hang out at ${n}` },
  { kind: 'art', text: (n) => `Go and see ${n}` },
  { kind: 'walk', amount: 800, text: () => 'Walk or run 800 m' },
  { kind: 'bike', amount: 1200, text: () => 'Ride 1.2 km on a Bike Share bike' },
  { kind: 'sit', amount: 20, text: () => 'Sit on a bench for 20 seconds' },
  { kind: 'meet', text: () => 'Chat with another player, or walk up to a famous alum' },
];

/** Daily-mission places: campus buildings worth a visit. */
export const DAILY_BUILDINGS = ['University Hall', 'Mills Memorial Library', 'H.G. Thode Library of Science & Engineering', 'John Hodgins Engineering Building', 'Burke Science Building', 'Gilmour Hall', 'Hamilton Hall', 'Chester New Hall', 'Togo Salmon Hall', 'Kenneth Taylor Hall', 'L.R. Wilson Hall', 'Michael G. DeGroote Centre for Learning and Discovery', 'DeGroote School of Business', 'David Braley Athletic Centre', 'McMaster Museum of Art', 'Alumni Memorial Hall', 'Arthur Bourns Building', 'Engineering Technology Building', 'Information Technology Building', 'General Sciences Building', 'Life Sciences Building', 'Psychology Building', 'Commons Building', 'Refectory', 'Ivor Wynne Centre'];
/** Outdoor spots for "hang out at" dailies (all reachable on foot: nothing inside a building). */
export const DAILY_SPOTS = ['BSB Field', 'JHE Field', 'Alumni Field', 'Faculty Hollow', 'Alumni Oasis Garden', 'Indigenous Circle', 'Marshall Pond', 'Mona Campbell Outdoor Track', 'Ron Joyce Stadium', '10 Acre Field', 'Churchill Park', 'Westdale Aviary'];
