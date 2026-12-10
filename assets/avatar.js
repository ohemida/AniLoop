export const FRAMES = [
  {id: 'classic', name: 'Classic', description: 'The original AniLoop profile.', price: 0},
  {id: 'silver', name: 'Silver lining', description: 'A polished silver outline.', price: 250},
  {id: 'orbit', name: 'Mauve orbit', description: 'Two rings, one endless loop.', price: 650},
  {id: 'starlit', name: 'Starlit loop', description: 'A constellation around your alias.', price: 1600},
  {id: 'fern', name: 'Night bloom', description: 'Sage corners for a quieter profile.', price: 400},
  {id: 'ink', name: 'Ink panel', description: 'A sharp frame inspired by manga panels.', price: 900},
  {id: 'lunar', name: 'Lunar arc', description: 'A crescent that follows your next loop.', price: 2200},
  {id: 'sakura', name: 'Sakura drift', description: 'Petals that drift around your picture.', price: 1200},
  {id: 'neon', name: 'Neon pulse', description: 'A city-night glow that shifts from pink to cyan.', price: 3000},
  {id: 'ember', name: 'Ember crown', description: 'A smouldering ring with a tiny crown.', price: 4000},
  {id: 'aurora', name: 'Aurora veil', description: 'Northern lights that slowly change colour.', price: 5500},
  {id: 'holo', name: 'Holo foil', description: 'An iridescent trading-card shine.', price: 7500},
  {id: 'galaxy', name: 'Galaxy loop', description: 'A deep-space ring with orbiting stars.', price: 10000},
  {id: 'al-orbs', name: 'Seven orbs', description: 'Orange orbs with red stars. Collect them all.', price: 2400},
  {id: 'al-plate', name: 'Ninja headband', description: 'A polished metal plate on a blue band.', price: 1800},
  {id: 'al-straw', name: 'Straw hat', description: 'Woven straw with a red band. A promise to keep.', price: 1500},
  {id: 'al-eye', name: 'Crimson eye', description: 'A red ring with three turning marks.', price: 4500},
  {id: 'al-wall', name: 'Titan wall', description: 'Stone blocks that keep something outside.', price: 3200},
  {id: 'al-note', name: 'Black notebook', description: 'A black cover with a thin white edge.', price: 2800},
];

const frames = new Set(FRAMES.map(({id}) => id));
const profilePicture = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const privatePicture = /^\/api\/account\/picture\?v=\d+$/;

export function avatarMarkup(name, url, esc, frame, {variant = 'player-avatar', initials, alt} = {}) {
  const ring = frames.has(frame) ? frame : 'classic';
  const fallback =
    initials ??
    Array.from(name || '?')
      .slice(0, variant === 'player-avatar' ? 1 : 2)
      .join('')
      .toUpperCase();
  const owned = variant.includes('appearance-avatar') || variant === 'avatar';
  const picture = profilePicture.test(url) || (owned && privatePicture.test(url));
  const content = picture
    ? `<img class="avatar-image${owned ? ' own-profile-picture' : ''}" src="${url}" alt="${esc(alt || '')}" decoding="async">`
    : esc(fallback);
  return `<span class="aniloop-avatar ${variant} frame-${ring}"${alt && picture ? '' : ' aria-hidden="true"'}>${content}</span>`;
}
