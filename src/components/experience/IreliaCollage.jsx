import { useEffect, useMemo, useState } from 'react';
import Popup from '../Popup.jsx';
import './ireliaCollage.css';

// Her two stickers, by name. Their width and height are the files' own.
const STICKERS = {
  roar: { src: '/irelia/sticker.webp', width: 1000, height: 770, alt: 'Sticker of Irelia roaring at the ceiling' },
  stare: { src: '/irelia/sticker-2.webp', width: 860, height: 982, alt: 'Sticker of Irelia staring wide-eyed' },
};

// Irelia's photos and videos (made by scripts/assets/prepare-irelia.sh), by the camera's numbers.
// tilt is a small lean in degrees, as each was stuck down by hand.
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

// The page as rows and columns inside each other, down to single pictures ('name' is her name, written
// on it). Nearly the same photos (the three on the chair, the two lying down) are kept apart.
const NAME_SHAPE = 2.35;
const row = (...children) => ({ row: true, children });
const col = (...children) => ({ row: false, children });

// Two of each sticker: where its middle goes (percent across and down the pictures), its width (percent
// of theirs), its turn in degrees, and whether it's mirrored. By eye for each layout, over the gaps and
// off her face in the photos. `gap`: between pictures, percent of the page's width.
const stick = (name, x, y, size, turn, mirrored = false) => ({ name, x, y, size, turn, mirrored });

const WIDE = {
  gap: 2.4,
  pictures: row(
    col('name', 6621, row(4405, 6620)),
    col(row(6691, 6748, 4339), 6623),
    col(6622, row(4406, 4408)),
  ),
  stickers: [
    stick('roar', 34, 60, 13, -8),
    stick('stare', 67, 47, 8.5, 9),
    stick('stare', 3, 63, 7.5, -10, true),
    stick('roar', 95, 95, 10.5, 7, true),
  ],
};
const MEDIUM = {
  gap: 3,
  pictures: col(
    row('name', 6621),
    row(6691, 6748, 4339, 4405),
    row(6622, 6620),
    row(4406, 6623, 4408),
  ),
  stickers: [
    stick('roar', 20, 23, 22, -8),
    stick('stare', 96, 47, 12, 9),
    stick('stare', 4, 74, 12, -10, true),
    stick('roar', 88, 97, 17, 7, true),
  ],
};
const NARROW = {
  gap: 4.5,
  pictures: col('name', 6621, row(4405, 6748), 6622, row(6691, 6620), row(4406, 4339), 6623, 4408),
  stickers: [
    stick('stare', 86, 7, 19, 9),
    stick('roar', 17, 41.5, 30, -8),
    stick('stare', 9, 65, 19, -10, true),
    stick('roar', 80, 98, 34, 7, true),
  ],
};

const MEDIUM_QUERY = '(max-width: 900px)';
const NARROW_QUERY = '(max-width: 560px)';
const STILL_QUERY = '(prefers-reduced-motion: reduce)';

const shapeOf = (item) => (item === 'name' ? NAME_SHAPE : ITEMS[item].width / ITEMS[item].height);

// Lays the page out so rows and columns all end flush and no picture is cropped, gaps and all. A part's
// width is a straight line of its height, `slope` and `start`: a picture's by its shape, a row's its
// parts' added up, a column's solved from its parts' heights.
function measure(node, gap) {
  if (!node.children) return { item: node, slope: shapeOf(node), start: 0 };
  const children = node.children.map((child) => measure(child, gap));
  const gaps = gap * (children.length - 1);
  const sum = (part) => children.reduce((total, child) => total + part(child), 0);
  if (node.row) return { row: true, children, slope: sum(({ slope }) => slope), start: sum(({ start }) => start) + gaps };
  const slope = 1 / sum((child) => 1 / child.slope);
  return { children, slope, start: slope * (sum((child) => child.start / child.slope) - gaps) };
}

// Each picture's place, in percent of the page's width; the last of them says how tall it all is.
function layOut(pictures, gap) {
  const places = [];
  const put = (part, x, y, width) => {
    const height = (width - part.start) / part.slope;
    if (part.item) places.push({ item: part.item, x, y, width, height });
    let along = 0;
    part.children?.forEach((child) => {
      const size = part.row ? child.slope * height + child.start : (width - child.start) / child.slope;
      if (part.row) put(child, x + along, y, size);
      else put(child, x, y + along, width);
      along += size + gap;
    });
    return height;
  };
  const tall = put(measure(pictures, gap), 0, 0, 100);
  return { places, tall };
}

// Her name in pencil, gone over twice as you do, a line under it and a paw print after.
const LETTERS = 'M12 88C19 82 26 72 30 62C27 76 21 93 28 98C35 102 46 86 53 64C51 58 56 56 61 63C65 67 70 65 74 64C71 78 65 94 72 98C80 102 92 91 99 83C109 74 109 59 100 61C88 64 84 93 98 98C110 102 124 84 134 60C143 38 147 11 138 12C127 14 121 80 129 95C135 102 146 88 156 62C153 77 148 93 155 98C162 102 170 92 179 82C185 63 205 57 208 69C201 57 181 64 178 83C176 103 197 101 208 67C205 81 201 95 208 98C215 101 224 93 233 82';
function Name() {
  return (
    <svg className="irelia-name" viewBox="0 0 282 120" role="img" aria-label="irelia">
      <path d={LETTERS} />
      <path d={LETTERS} className="irelia-name-again" transform="translate(1.6 1.1) rotate(0.4)" />
      <path d="M32 42l1.5 2.5M160 41l1.2 2.8" className="irelia-name-dots" />
      <path d="M16 113C60 105 118 110 166 106S226 107 240 104C214 109 180 112 150 114" className="irelia-name-line" />
      <g className="irelia-name-paw" transform="translate(258 62) rotate(16)">
        <path d="M-9 9C-10 2-4-2 0-2S10 2 9 9C8 14 3 11 0 11S-8 14-9 9Z" />
        <ellipse cx="-11" cy="-4" rx="3.2" ry="4.6" transform="rotate(-24 -11 -4)" />
        <ellipse cx="-4" cy="-11" rx="3.3" ry="5" transform="rotate(-8 -4 -11)" />
        <ellipse cx="4.5" cy="-11" rx="3.3" ry="5" transform="rotate(8 4.5 -11)" />
        <ellipse cx="11.5" cy="-4" rx="3.2" ry="4.6" transform="rotate(24 11.5 -4)" />
      </g>
    </svg>
  );
}

// How each picture is taped down: over its top edge, or across two corners; and with which tape.
const TAPES = ['top', 'corners', 'top', 'corners'];
const TAPE_COLORS = ['kraft', 'pink', 'blue'];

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

// Irelia, the cat, in a popup in the middle of the screen: a page of a sketchbook with her photos and
// videos taped in (silent gifs, or a still of each for people who ask for less motion), her name, and
// stickers of her. Rendered only while open, so none of it loads before. Closed with its ×, a click
// outside it, or Escape.
export default function IreliaCollage({ onClose }) {
  const narrow = useMedia(NARROW_QUERY);
  const medium = useMedia(MEDIUM_QUERY);
  const still = useMedia(STILL_QUERY);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const { gap, pictures, stickers } = (narrow && NARROW) || (medium && MEDIUM) || WIDE;
  const { places, tall } = useMemo(() => layOut(pictures, gap), [pictures, gap]);
  return (
    <Popup onClose={onClose} className="irelia-popup" label="Irelia">
      <div className="irelia-page" style={{ aspectRatio: 100 / tall }}>
        {places.map(({ item, x, y, width, height }, i) => {
          const at = { left: `${x}%`, top: `${(y / tall) * 100}%`, width: `${width}%`, height: `${(height / tall) * 100}%` };
          if (item === 'name') return <div key={item} className="irelia-title" style={at}><Name /></div>;
          const { src, still: first, width: wide, height: high, alt, tilt } = ITEMS[item];
          return (
            <div key={item} className="irelia-print" data-tape={TAPES[i % TAPES.length]} data-color={TAPE_COLORS[i % TAPE_COLORS.length]} style={{ ...at, '--tilt': `${tilt}deg` }}>
              <img src={(still && first) || src} width={wide} height={high} alt={alt} decoding="async" />
            </div>
          );
        })}
        {stickers.map((sticker, i) => (
          <Sticker key={i} sticker={sticker} first={stickers.findIndex(({ name }) => name === sticker.name) === i} />
        ))}
      </div>
    </Popup>
  );
}
