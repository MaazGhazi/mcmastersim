// Famous McMaster alumni, out for a stroll around campus. Walk up to one to add them to your passport.
// `home`: the building they wander around (OSM name); `look`: their outfit (just a costume, not a likeness).
// To add more people (e.g. McMaster creators), add entries here: they appear on campus and in the passport.
export const ALUMNI = [
  {
    id: 'alum-strickland',
    name: 'Donna Strickland',
    code: 'NOBEL',
    note: "B.Eng. Engineering Physics '81",
    description: 'Donna Strickland studied engineering physics at McMaster (class of ’81) and shared the 2018 Nobel Prize in Physics for chirped pulse amplification, the technique behind today’s high-intensity lasers.',
    home: 'John Hodgins Engineering Building',
    look: { skin: 0, hair: 'short', hairCol: 7, top: 'jacket', topCol: '#7a003c', pants: '#2e3338', shoes: '#1b1b1d', glasses: true, backpack: false },
  },
  {
    id: 'alum-scholes',
    name: 'Myron Scholes',
    code: 'B-S',
    note: "B.A. Economics '62",
    description: 'Myron Scholes earned his economics degree at McMaster in 1962. He co-created the Black–Scholes model for pricing options and shared the 1997 Nobel Memorial Prize in Economic Sciences.',
    home: 'Kenneth Taylor Hall',
    look: { skin: 0, hair: 'short', hairCol: 6, top: 'jacket', topCol: '#1f2a44', pants: '#3a3a3a', shoes: '#1b1b1d', glasses: true, backpack: false },
  },
  {
    id: 'alum-bondar',
    name: 'Roberta Bondar',
    code: 'SPACE',
    note: "M.D. '77",
    description: 'Roberta Bondar earned her medical degree at McMaster in 1977. In 1992 she flew on the Space Shuttle Discovery and became the first Canadian woman in space.',
    home: 'Michael G. DeGroote Centre for Learning and Discovery',
    look: { skin: 0, hair: 'short', hairCol: 2, top: 'coveralls', topCol: '#1f3b70', pants: '#1f3b70', shoes: '#ece8df', backpack: false },
  },
  {
    id: 'alum-short',
    name: 'Martin Short',
    code: 'SCTV',
    note: "Class of '72",
    description: 'Martin Short graduated from McMaster in 1972 before becoming a comedy star on SCTV and Saturday Night Live, and in films and shows from Three Amigos! to Only Murders in the Building.',
    home: 'McMaster University Student Centre',
    look: { skin: 0, hair: 'short', hairCol: 0, top: 'jacket', topCol: '#1b1b1d', pants: '#20232a', shoes: '#1b1b1d', backpack: false },
  },
  {
    id: 'alum-levy',
    name: 'Eugene Levy',
    code: 'CREEK',
    note: "Class of '70",
    description: 'Eugene Levy studied at McMaster (class of ’70). He became a star of SCTV, and later co-created and starred in Schitt’s Creek, which swept the comedy categories at the 2020 Emmys.',
    home: 'Togo Salmon Hall',
    look: { skin: 0, hair: 'curly', hairCol: 0, top: 'jacket', topCol: '#5b4a3a', pants: '#2e3338', shoes: '#5c5c60', glasses: true, backpack: false },
  },
];
