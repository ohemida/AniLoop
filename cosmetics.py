"""Local cosmetic catalogue. Prices and item types mirror the cloud catalogue."""

ITEMS = (
    ('silver', 'Silver lining', 250, 'frame'),
    ('orbit', 'Mauve orbit', 650, 'frame'),
    ('starlit', 'Starlit loop', 1600, 'frame'),
    ('fern', 'Night bloom', 400, 'frame'),
    ('ink', 'Ink panel', 900, 'frame'),
    ('lunar', 'Lunar arc', 2200, 'frame'),
    ('sakura', 'Sakura drift', 1200, 'frame'),
    ('neon', 'Neon pulse', 3000, 'frame'),
    ('ember', 'Ember crown', 4000, 'frame'),
    ('aurora', 'Aurora veil', 5500, 'frame'),
    ('holo', 'Holo foil', 7500, 'frame'),
    ('galaxy', 'Galaxy loop', 10000, 'frame'),
    ('title-rookie', 'Rookie Looper', 0, 'title'),
    ('title-sleuth', 'Scene Sleuth', 350, 'title'),
    ('title-oracle', 'Opening Oracle', 500, 'title'),
    ('title-otaku', 'Certified Otaku', 1200, 'title'),
    ('title-sensei', 'Anime Sensei', 2800, 'title'),
    ('title-legend', 'Loop Legend', 6500, 'title'),
    ('name-sakura', 'Sakura pink', 300, 'name'),
    ('name-ice', 'Glacier blue', 500, 'name'),
    ('name-gold', 'Gold leaf', 1200, 'name'),
    ('name-sunset', 'Sunset gradient', 2500, 'name'),
    ('name-aurora', 'Aurora shimmer', 6000, 'name'),
    ('banner-dusk', 'Mauve dusk', 350, 'banner'),
    ('banner-sakura', 'Sakura night', 900, 'banner'),
    ('banner-manga', 'Manga panel', 1600, 'banner'),
    ('banner-city', 'Neon city', 2800, 'banner'),
    ('banner-stars', 'Starfield', 5000, 'banner'),
    ('effect-sparkle', 'Sparkle burst', 500, 'effect'),
    ('effect-sakura', 'Petal storm', 1200, 'effect'),
    ('effect-confetti', 'Confetti', 2500, 'effect'),
    ('effect-fireworks', 'Fireworks', 5500, 'effect'),
)
COSMETICS = {item: {'id': item, 'name': name, 'price': price, 'type': kind} for item, name, price, kind in ITEMS}
DEFAULT_SLOTS = {'title': 'title-rookie', 'name': None, 'banner': None, 'effect': None}
DEFAULT_LOOK = {'frame': 'classic', 'title': 'title-rookie', 'nameStyle': None, 'banner': None}
