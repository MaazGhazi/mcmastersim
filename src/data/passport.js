// The Mac passport: places to visit. `target` is resolved against the map at runtime:
//   { building: '<OSM name>' }   inside or within a few metres of that building
//   { poi: '<OSM name>' }        within `r` metres of the nearest point of interest with that name
//   { art: '<OSM name>' }        within `r` metres of that artwork
//   { place: '<name prefix>' }   inside that named area
//   { near: [lat, lon], r }      within r metres of a point
//   { study: 1 }, { lab: 7 }     a focus session finished in Thode; that mark or better in MDCL's lab
//   { swim: true }               in the water
// `code` is what's printed on the stamp.
export const PASSPORT = [
  { id: 'snap-university-hall', title: 'Snap a photo of University Hall', code: 'UH', description: 'Grab a pic of University Hall, one of the oldest McMaster buildings still in use.', target: { building: 'University Hall' } },
  { id: 'study-in-mills', title: 'Hit the books at Mills Library', code: 'MML', description: 'Settle in at Mills Memorial Library, the library for the humanities and social sciences.', target: { building: 'Mills Memorial Library' } },
  { id: 'grind-at-thode', title: 'Grind out a study session at Thode', code: 'THODE', description: 'Camp out in the science and engineering library, then refuel at the Reactor Cafe inside.', target: { building: 'H.G. Thode Library of Science & Engineering' } },
  { id: 'focus-at-thode', title: 'Finish a focus session inside Thode', code: 'FOCUS', description: 'Walk in through Thode’s doors (Mills and the Health Sciences Library count too), find a seat, start a focus timer and see it through to the end.', target: { study: 1 } },
  { id: 'dance-at-bsb', title: 'Dance at DJ Mingz’s set', code: 'MINGZ', description: 'Find the stage on BSB Field, get in the crowd and press E to dance.', target: { dance: 1 } },
  { id: 'lab-at-mdcl', title: 'Pass a lab in MDCL', code: 'LAB', description: 'Put on a lab coat in MDCL’s teaching lab and get at least 7 out of 12 (a B-) on a titration.', target: { lab: 7 } },
  { id: 'find-the-reactor', title: 'Find the campus nuclear reactor', code: 'MNR', description: 'Track down the McMaster Nuclear Reactor, the Commonwealth’s first university-based research reactor when it opened in 1959.', target: { building: 'McMaster Nuclear Reactor' } },
  { id: 'spot-the-iron-ring', title: 'Spot the giant Iron Ring', code: 'JHE', description: 'Find the giant iron ring sculpture outside the John Hodgins Engineering Building.', target: { art: 'The Iron Ring', r: 14 } },
  { id: 'hang-out-at-the-student-centre', title: 'Hang out at the Student Centre', code: 'MUSC', description: 'Kill time between classes at the Student Centre, home to La Piazza and TwelvEighty.', target: { building: 'McMaster University Student Centre' } },
  { id: 'load-up-at-centro', title: 'Load up a tray at Centro', code: 'CENTRO', description: 'Eat at Centro, McMaster’s largest dining hall, in the Commons Building.', target: { poi: 'Centro', r: 18 } },
  { id: 'grab-a-bite-at-the-phoenix', title: 'Grab a bite at The Phoenix', code: 'PHX', description: 'Visit The Phoenix, the grad students’ bar and grill in the Refectory, a tradition since 1969.', target: { poi: 'The Phoenix', r: 16 } },
  { id: 'go-veggie-at-bridges', title: 'Go veggie at Bridges Cafe', code: 'BRIDGES', description: 'Eat at Bridges, billed as the first all-vegetarian restaurant on a Canadian university campus.', target: { poi: 'Bridges Cafe', r: 16 } },
  { id: 'grab-a-willy-dog', title: 'Grab a Willy Dog', code: 'WILLY', description: 'Order from the hot dog cart that has served McMaster for over 20 years.', target: { poi: 'Willy Dog', r: 14 } },
  { id: 'make-a-timmies-run', title: 'Make a Timmies run', code: 'TIMS', description: 'Grab a double-double at Tim Hortons before an early lecture.', target: { poi: 'Tim Hortons', r: 16 } },
  { id: 'shelbys-run', title: 'Make a late-night Shelby’s run', code: 'SHELBYS', description: 'Leave campus, cross Main Street West and find Shelby’s, a few doors down from BAB Korean.', target: { building: 'Shelby’s Legendary Shawarma' } },
  { id: 'find-man-releasing-eagles', title: 'Find Man Releasing Eagles', code: 'ART', description: 'Track down George Wallace’s 1973 steel sculpture of a man setting eagles free.', target: { art: 'Man Releasing Eagles', r: 14 } },
  { id: 'say-hi-to-the-senator', title: 'Say hi to Senator McMaster', code: '1887', description: 'Visit the 2014 bronze of Senator William McMaster, whose bequest helped found the university.', target: { art: 'Senator William McMaster', r: 14 } },
  { id: 'cheer-on-the-marauders', title: 'Cheer on the Marauders at Ron Joyce', code: 'MAC', description: 'Visit Ron Joyce Stadium, home of Marauders football, the 2011 Vanier Cup champs.', target: { place: 'Ron Joyce Stadium' } },
  { id: 'run-a-lap', title: 'Run a lap of the Mona Campbell track', code: '400M', description: 'Step onto the outdoor track next to the stadium. Bonus points for actually running.', target: { place: 'Mona Campbell Outdoor Track' } },
  { id: 'work-out-at-the-dbac', title: 'Work out at the DBAC', code: 'DBAC', description: 'Break a sweat at the David Braley Athletic Centre, one of the Marauders’ home venues.', target: { building: 'David Braley Athletic Centre' } },
  { id: 'tour-the-museum-of-art', title: 'Tour the McMaster Museum of Art', code: 'MMA', description: 'Check out the galleries, then hunt down the museum’s sculptures scattered across campus.', target: { building: 'McMaster Museum of Art' } },
  { id: 'catch-the-bus', title: 'Catch a bus at the campus terminal', code: 'HSR', description: 'The McMaster University Bus Terminal: your ride to the rest of Hamilton.', target: { poi: 'McMaster University Bus Terminal', r: 30 } },
  { id: 'hike-to-sassafras-point', title: 'Hike to Sassafras Point', code: 'COOTES', description: 'Follow the trails north of campus out to Sassafras Point on Cootes Paradise.', target: { poi: 'Sassafras Point', r: 45 } },
  { id: 'spot-an-osprey', title: 'Explore Cootes Paradise', code: 'RBG', description: 'Wander into the Cootes Paradise marsh, an Important Bird Area. Keep your eyes peeled for ospreys.', target: { place: 'Cootes Paradise' } },
  { id: 'take-a-dip', title: 'Take an ill-advised dip in Cootes', code: 'SPLASH', description: 'You did not have to do this. You did it anyway.', target: { swim: true } },
  { id: 'catch-a-movie-at-the-westdale', title: 'Catch a movie at the Westdale', code: 'FILM', description: 'See a film at the Westdale Theatre, the neighbourhood’s Art Deco cinema, renovated in 2019.', target: { poi: 'Westdale Theatre', r: 22 } },
  { id: 'wander-westdale-village', title: 'Wander Westdale Village', code: 'KING ST', description: 'Browse the shops and cafés of Westdale Village on King Street, a short walk east of campus.', target: { near: [43.26191, -79.90497], r: 110 } },
  { id: 'climb-at-the-feather-gym', title: 'Climb at the Feather Family gym', code: 'CLIMB', description: 'Chalk up and tackle a route at the Feather Family Climbing Gym.', target: { poi: 'Feather Family Climbing Gym', r: 22 } },
];
