/**
 * How-to guides for the searches a tennis captain actually types (Get4th does this for pickleball).
 * Each ends with "set it up" pointing at /play/new with the sentence filled in. Plain advice first;
 * the product is the shortcut, not the pitch. Keep every claim true to what /p does today.
 */
export type Guide = {
  slug: string;
  title: string;
  description: string;
  intro: string;
  sections: { h: string; p: string[] }[];
  /** Sentence for /play/new?q= */
  setup: string;
  setupLabel: string;
};

export const GUIDES: Guide[] = [
  {
    slug: 'tennis-doubles-social-13-players-3-courts',
    title: 'How to run a tennis doubles social with 13 players on 3 courts',
    description: 'Twelve play, one sits each round, and everyone gets new partners. How to rotate 13 players on 3 courts so the sit-outs stay fair and nobody does math between rounds.',
    intro: 'Thirteen is the number that wrecks a doubles social. Three courts hold twelve, so one person sits every round, and by round three someone has sat twice while someone else never has. Here is how to keep it fair.',
    sections: [
      { h: 'Decide the round length first', p: [
        'Timed rounds beat "first to six games" when one player is sitting: everyone comes off together and the next round starts on time. Twenty to twenty-five minutes works for most club socials; two hours gives you five or six rounds.',
        'Announce it up front: "Twenty minutes, play it out, then we rotate." Score by games, not sets.',
      ] },
      { h: 'Rotate the sit-out so nobody sits twice before everyone sits once', p: [
        'With 13 players and 12 spots, each person should sit about once in 13 rounds. You won\'t play 13 rounds, so the rule that matters is: no second sit-out until everyone has had one, and never two rounds in a row.',
        'Change partners every round. Over five rounds each player should get five different partners, so the night feels social rather than a fixed-pairs event.',
      ] },
      { h: 'Balance the courts by level', p: [
        'Round one: put a stronger and a newer player on every court instead of stacking the best four on court one. After that, group courts by how people are doing so the scores stay close.',
        'If you know people\'s ratings (NTRP or UTR), use them for round one. If you don\'t, ask everyone to pick a level when they sign up.',
      ] },
      { h: 'Plan for the person who shows up late (and the one who leaves early)', p: [
        'Someone always arrives in round two. They should join the next round, not wait for a full reshuffle. Someone always has to leave at 8:15. Take them out and let the next round fill around them.',
        'This is where paper falls apart: every change means redoing the whole sheet.',
      ] },
    ],
    setup: 'Tennis doubles social, 13 players, 3 courts',
    setupLabel: 'Set up a 13-player social in 60 seconds',
  },
  {
    slug: 'tennis-king-of-the-court',
    title: 'How to run tennis King of the Court (up and down the river)',
    description: 'Winners move up a court, losers move down, partners split every round. The rules, how many courts and players you need, and how to keep it moving.',
    intro: 'King of the Court (also called up and down the river) is the most fun format for a mixed-level group: winners climb toward court one, and every round you split from your partner, so the best players end up on top without anyone being stuck with them all night.',
    sections: [
      { h: 'The rules in one paragraph', p: [
        'Play short timed rounds of doubles. When time is up, the winners on each court move up one court and the losers move down one. The top court\'s winners stay on court one; the bottom court\'s losers stay on the bottom court. Then each pair splits, so you play with a new partner every round.',
        'Court one is the "King\'s court." Whoever finishes the night there, or wins the most rounds, takes the crown.',
      ] },
      { h: 'How many players and courts', p: [
        'Four players per court: 8 players on 2 courts, 12 on 3, 16 on 4. With an odd number, rotate a sit-out the same way you would at a social and bring them back in on the bottom court.',
        'Three or more courts is where it gets good. Two courts is just a ladder of two.',
      ] },
      { h: 'Ties and timing', p: [
        'Ties will happen when time runs out. Decide before the first round: play one deciding point, or the team that won the last game moves up. Say it out loud so nobody argues on court three.',
        'Ten to fifteen minutes a round keeps the movement going. Longer rounds make it a regular social.',
      ] },
      { h: 'Keep score where everyone can see it', p: [
        'The format only works if everyone knows which court they\'re on next. Shout it, write it on a whiteboard, or put each player\'s next court on their phone.',
      ] },
    ],
    setup: 'Tennis King of the Court, 12 players, 3 courts',
    setupLabel: 'Set up King of the Court in 60 seconds',
  },
  {
    slug: 'mixed-level-tennis-social',
    title: 'How to run a mixed-level tennis social everyone enjoys',
    description: 'A 3.0 and a 4.5 at the same social: how to pair and rotate so the newer players aren\'t run off the court and the strong players still get good tennis.',
    intro: 'The hardest part of a club social isn\'t the courts or the snacks. It\'s the 3.0 who gets paired against two 4.5s in round one and doesn\'t come back. Here\'s how to mix levels so everyone has a good night.',
    sections: [
      { h: 'Know the levels before the first ball', p: [
        'Ask for a rating or a self-rating when people sign up. NTRP or UTR is best; "beginner, intermediate, advanced" is enough. Without it you\'re guessing in front of everyone.',
      ] },
      { h: 'Round one: spread the strength', p: [
        'Put one stronger and one newer player on each side of every court, so each team has a mix. The strong player sets the pace and the newer player gets real rallies. Nobody starts the night with a blowout.',
      ] },
      { h: 'After that, group by how people are actually playing', p: [
        'From round two, group courts by results so far, while still rotating partners. Close scores keep everyone engaged; people tolerate a loss far better than a 6-0.',
      ] },
      { h: 'Small things that keep people coming back', p: [
        'Fair sit-outs, a clear "you\'re on court 2 with Sam next," and a quick recap at the end with who won and the best match. The recap is what gets shared in the group chat, and the group chat is how next week fills.',
      ] },
    ],
    setup: 'Tennis doubles social, mixed levels, 16 players, 4 courts',
    setupLabel: 'Set up a mixed-level social in 60 seconds',
  },
];

export const guideBySlug = (slug: string) => GUIDES.find((g) => g.slug === slug) ?? null;
