import { useEffect, useState } from 'react';
import Popup from '../Popup.jsx';
import './ireliaCollage.css';

// Her two stickers, by name. Their width and height are the files' own.
const STICKERS = {
  roar: { src: '/irelia/sticker.webp', width: 1000, height: 770, alt: 'Sticker of Irelia roaring at the ceiling' },
  stare: { src: '/irelia/sticker-2.webp', width: 860, height: 982, alt: 'Sticker of Irelia staring wide-eyed' },
};

// Irelia's photos and videos (made by scripts/assets/prepare-irelia.sh), by the camera's numbers.
// tilt is a small lean in degrees, so the collage looks stuck down by hand.
const photo = (n, width, height, tilt, alt) => ({ src: `/irelia/photo-${n}.webp`, width, height, tilt, alt });
const video = (n, width, height, tilt, alt) => ({
  src: `/irelia/video-${n}.gif`, still: `/irelia/video-${n}-still.webp`, width, height, tilt, alt,
});

const ITEMS = {
  4405: photo(4405, 750, 1000, -0.8, 'Irelia up on her hind legs against a leather chair, licking a loose thread'),
  4406: photo(4406, 750, 1000, 0.9, 'Irelia tilting her head over her paw on the arm of the chair'),
  4408: photo(4408, 750, 1000, -0.5, 'Irelia with her ears back, chewing the corner of the chair'),
  6620: photo(6620, 750, 1000, -1, 'Irelia sitting on the floor scratching her ear with a back leg'),
  6621: photo(6621, 1000, 750, 0.6, 'Irelia stretched out on the floor, staring wide-eyed at the camera'),
  6622: photo(6622, 1000, 750, -0.7, 'Irelia lying down, a blur as she shakes her head'),
  6623: photo(6623, 1000, 750, 0.8, 'Irelia lying down, looking off to the side'),
  4339: video(4339, 320, 568, 0.8, 'Irelia begging at a pizza box, then being shooed away'),
  6691: video(6691, 288, 512, -0.9, 'Irelia held up in the air, then put down on the counter and hopping off'),
  6748: video(6748, 288, 512, 0.7, 'Irelia sitting on the kitchen counter being petted'),
};

// The collage as rows and columns inside each other, down to single pictures. The three photos on
// the chair are nearly the same, as are two lying down, so neither sort sits next to its own kind.
const row = (...children) => ({ row: true, children });
const col = (...children) => ({ row: false, children });

// The stickers slapped over it, a few of each: where its middle goes (percent across and down the
// collage), its width (percent of the collage's), its turn in degrees, and whether it's mirrored.
// Placed by eye for each layout, off her face in the photos.
const stick = (name, x, y, size, turn, mirrored = false) => ({ name, x, y, size, turn, mirrored });

const WIDE = {
  pictures: row(
    col(6622, row(4405, 6748), 6623),
    col(row(4406, 6691), 6621),
    col(row(4339, 6620), 4408),
  ),
  stickers: [
    stick('roar', 40, 80, 28, -8),
    stick('stare', 68, 45, 12, 14),
    stick('roar', 27, 32, 11, 18, true),
    stick('stare', 91, 84, 15, -20),
    stick('stare', 3, 65, 9, 24, true),
    stick('roar', 84, 34, 10, -24),
  ],
};
const MEDIUM = {
  pictures: row(
    col(6622, row(4405, 6748), 6621, row(4406, 4339)),
    col(row(6620, 6691), 6623, 4408),
  ),
  stickers: [
    stick('roar', 78, 88, 42, -10),
    stick('stare', 49, 26, 17, 14),
    stick('roar', 9, 73, 18, 16, true),
    stick('stare', 93, 52, 15, -18),
    stick('roar', 48, 77, 15, -22),
    stick('stare', 5, 23, 11, 24, true),
  ],
};
const NARROW = {
  pictures: col(6621, row(4405, 6748), 6622, row(6691, 6620), row(4406, 4339), row(6623, 4408)),
  stickers: [
    stick('roar', 28, 14, 55, -8),
    stick('stare', 87, 34.5, 26, 14),
    stick('roar', 10, 52, 26, 16, true),
    stick('stare', 45, 70, 26, -14),
    stick('roar', 58, 87.5, 24, -20),
    stick('stare', 11, 95, 18, 22, true),
  ],
};

const MEDIUM_QUERY = '(max-width: 900px)';
const NARROW_QUERY = '(max-width: 560px)';
const STILL_QUERY = '(prefers-reduced-motion: reduce)';

// Width over height: a row's shapes add up; a column's do so upside down.
function shape(node) {
  if (!node.children) return ITEMS[node].width / ITEMS[node].height;
  if (node.row) return node.children.reduce((sum, child) => sum + shape(child), 0);
  return 1 / node.children.reduce((sum, child) => sum + 1 / shape(child), 0);
}

// Each part takes room by its shape, so everything ends flush with no picture cropped, but for the
// few pixels the gaps take. (Shares are in hundreds: flex leaves room empty when they add to under 1.)
function Part({ node, grow, still }) {
  if (node.children) {
    return (
      <div className={node.row ? 'irelia-row' : 'irelia-col'} style={{ flexGrow: grow }}>
        {node.children.map((child, i) => (
          <Part key={i} node={child} grow={100 * (node.row ? shape(child) : 1 / shape(child))} still={still} />
        ))}
      </div>
    );
  }
  const item = ITEMS[node];
  return (
    <div className="irelia-item" style={{ flexGrow: grow, '--tilt': `${item.tilt}deg` }}>
      <img src={(still && item.still) || item.src} width={item.width} height={item.height} alt={item.alt} decoding="async" />
    </div>
  );
}

// One sticker, wiggling when hovered. Only the first of each is described; the rest are the joke.
function Sticker({ sticker: { name, x, y, size, turn, mirrored }, first }) {
  const { src, width, height, alt } = STICKERS[name];
  return (
    <div
      className="irelia-sticker"
      style={{ left: `${x}%`, top: `${y}%`, width: `${size}%`, transform: `translate(-50%, -50%) rotate(${turn}deg)${mirrored ? ' scaleX(-1)' : ''}` }}
    >
      <img src={src} width={width} height={height} alt={first ? alt : ''} decoding="async" />
    </div>
  );
}

function useMedia(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

// Irelia, the cat, in a popup in the middle of the screen: just a collage of her photos and videos
// (silent gifs, or a still of each for people who ask for less motion), with stickers of her slapped
// all over it. Rendered only while open, so
// none of it loads before. Closed with its ×, a click outside it, or Escape.
export default function IreliaCollage({ onClose }) {
  const narrow = useMedia(NARROW_QUERY);
  const medium = useMedia(MEDIUM_QUERY);
  const still = useMedia(STILL_QUERY);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const { pictures, stickers } = (narrow && NARROW) || (medium && MEDIUM) || WIDE;
  return (
    <Popup onClose={onClose} className="irelia-popup" label="Irelia">
      <div className="irelia-collage" style={{ aspectRatio: shape(pictures) }}>
        <Part node={pictures} grow={1} still={still} />
        {stickers.map((sticker, i) => (
          <Sticker key={i} sticker={sticker} first={stickers.findIndex(({ name }) => name === sticker.name) === i} />
        ))}
      </div>
    </Popup>
  );
}
