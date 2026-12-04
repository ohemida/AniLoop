// Colour order is shared by the solo, Party and Co-op views.
const order = {hit: 0, near: 1, miss: 2, unknown: 3};

export function groupAnidleTags(items, {limit = Infinity, locale = 'en'} = {}) {
  const sorted = items.toSorted(
    ([a, first], [b, second]) => order[first] - order[second] || a.localeCompare(b, locale),
  );
  const visible = [],
    hidden = [];
  for (const item of sorted) {
    if (item[1] === 'miss' || visible.length >= limit) hidden.push(item);
    else visible.push(item);
  }
  return {visible, hidden};
}
