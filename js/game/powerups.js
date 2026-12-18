import { weightedIndex } from './util.js';

// Every power-up pill. `label` is printed on the falling capsule; catching one shows `name` and
// `desc` in a banner. `color` is a name from the palette in themes.js. `weight` sets how often it
// drops relative to the others; bad ones are scaled up by each level's `bad` factor.
// The keys (tiff, cold, ...) are only names the code uses for each effect; players never see them.
export const POWERUPS = {
  tiff:    { label: 'OAIS',     name: 'ISO 14721 compliant',            desc: 'Bigger paddle',                    good: true,  weight: 10,  dur: 20, color: 'cyan' },
  lockss:  { label: 'LOCKSS',   name: 'Lots of copies keep stuff safe', desc: '+2 balls',                         good: true,  weight: 8,            color: 'green' },
  cold:    { label: 'EMULATE',  name: 'Emulation',                      desc: 'Ball slows to 486 speed',          good: true,  weight: 8,   dur: 12, color: 'ice' },
  ingest:  { label: 'SIP',      name: 'Submission Information Package', desc: 'Catch the ball - SPACE to submit', good: true,  weight: 7,   dur: 15, color: 'yellow' },
  scan:    { label: 'DROID',    name: 'Format identification',          desc: 'Lasers - SPACE to fire',           good: true,  weight: 7,   dur: 10, color: 'orange' },
  crawl:   { label: 'WARC',     name: 'Crawl scope: everything',        desc: 'Ball plows through bricks',        good: true,  weight: 5,   dur: 8,  color: 'pink' },
  backup:  { label: 'BAGIT',    name: 'Bag it (RFC 8493)',              desc: 'Saves your next miss',             good: true,  weight: 6,            color: 'blue' },
  restore: { label: 'DIP',      name: 'Dissemination Information Package', desc: 'Extra life',                    good: true,  weight: 2,            color: 'white' },
  migrate: { label: 'MIGRATE',  name: 'Format migration',               desc: 'Skip to the next level',           good: true,  weight: 1.2, minLevel: 4, maxLevel: 11, color: 'lilac' },
  rot:     { label: 'ROT',      name: 'Bit rot',                        desc: 'Paddle shrinks',                   good: false, weight: 6,   dur: 12, color: 'danger' },
  deluge:  { label: 'MPLP',     name: 'More Product, Less Process',     desc: 'Ball speeds up',                   good: false, weight: 6,   dur: 10, color: 'danger' },
  linkrot: { label: '404',      name: 'Reference rot',                  desc: 'Ball goes missing',                good: false, weight: 4,   dur: 3,  minLevel: 9, color: 'danger' },
};

export const POWERUP_KEYS = Object.keys(POWERUPS);

// Pick a power-up for a level (1-based level number and its definition).
export function pickPowerup(levelNumber, levelDef, rnd) {
  const weights = POWERUP_KEYS.map((k) => {
    const p = POWERUPS[k];
    if (p.minLevel && levelNumber < p.minLevel) return 0;
    if (p.maxLevel && levelNumber > p.maxLevel) return 0;
    return p.good ? p.weight : p.weight * levelDef.bad;
  });
  return POWERUP_KEYS[weightedIndex(weights, rnd)];
}
