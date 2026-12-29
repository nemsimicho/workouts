// Your default program. In the app, edits are made on the Program tab.
// bw = bodyweight move (weight is what you add); assist = can be done with help;
// back = skipped during a back flare-up; rest is in seconds.
const X = (name, sets, lo, hi, rest, o = {}) => ({ name, sets, lo, hi, rest, ...o });
const DEFAULT_PROGRAM = [
  { id: 'd1', name: 'Day 1', focus: 'Glutes and squat', dow: 1, ex: [
    X('Hip thrust', 3, 6, 10, 150), X('Hack squat or leg press', 3, 8, 12, 150),
    X('Machine chest press', 3, 6, 10, 150), X('Chest-supported row', 3, 8, 12, 120),
    X('45° back extension', 2, 10, 15, 90, { bw: true, back: true }), X('Cable lateral raise', 2, 10, 15, 60) ] },
  { id: 'd2', name: 'Day 2', focus: 'Hinge and pull-ups', dow: 3, ex: [
    X('Romanian deadlift', 3, 8, 10, 180, { back: true }), X('Pull-up', 3, 5, 10, 150, { bw: true, assist: true }),
    X('Incline press', 3, 8, 12, 150), X('Leg extension', 2, 10, 15, 90),
    X('Hip abduction machine', 2, 12, 15, 60), X('Biceps curl', 2, 8, 12, 60), X('Triceps pushdown', 2, 8, 12, 60) ] },
  { id: 'd3', name: 'Day 3', focus: 'Single leg', dow: 5, ex: [
    X('Reverse lunge', 3, 8, 10, 120, { side: true }), X('Seated leg curl', 3, 8, 12, 90),
    X('Cable row', 3, 8, 12, 120), X('Cable or machine fly', 2, 10, 15, 90),
    X('45° back extension', 2, 12, 15, 90, { bw: true, back: true }), X('Cable lateral raise', 2, 10, 15, 60),
    X('Calf raise', 2, 8, 12, 60) ] },
];
const WARMUP = [
  ['Cat-camel', '8 slow reps'], ['Bird dog', '5 per side, hold 5 sec'], ['Side plank', '2 x 20 sec per side'],
  ['90/90 hip switches', '8 per side'], ['Hip flexor stretch', '30 sec per side'], ['Lighter sets of your first lift', '2-3 sets'],
];
const CARDIO = { 2: ['Bike', '30-40 min, easy pace'], 6: ['Run', '20-30 min, easy. Run/walk is fine'] };
