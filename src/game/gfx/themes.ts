// Место действия арены: фон, порода, цвета кромки, воды и пыли. У каждой арены своё постоянное место.
export interface Theme {
  bg: string;
  tile: 'rock' | 'concrete';
  rock: string; // цвет породы у поверхности
  deep: string; // цвет в глубине
  crust: string; // верхняя кромка, по которой ездят
  cover: 'grass' | 'stones' | 'none'; // что лежит на кромке
  water: number; // толща
  waterDeep: number;
  foam: number; // гребень
  dust: number; // пыль из-под колёс
  mote: number; // пылинки в воздухе
}

const THEMES: Record<string, Theme> = {
  desert: { bg: 'desert', tile: 'rock', rock: '#a8714c', deep: '#3d241d', crust: '#e2b57c', cover: 'stones', water: 0x3f7f86, waterDeep: 0x173b45, foam: 0xe9f4e4, dust: 0xd9b48a, mote: 0xffe2b0 },
  sunset: { bg: 'sunset', tile: 'rock', rock: '#806a78', deep: '#2a2036', crust: '#c79a78', cover: 'stones', water: 0x8a5a72, waterDeep: 0x33264a, foam: 0xffdcb8, dust: 0xc9a08e, mote: 0xffc890 },
  mountains: { bg: 'mountains', tile: 'rock', rock: '#7b8088', deep: '#262d39', crust: '#84a563', cover: 'grass', water: 0x3e7f98, waterDeep: 0x153a50, foam: 0xf0f8fa, dust: 0xb5ad98, mote: 0xffffff },
  forest: { bg: 'forest', tile: 'rock', rock: '#6f6a5c', deep: '#202924', crust: '#7d9a50', cover: 'grass', water: 0x3f7468, waterDeep: 0x16332f, foam: 0xe4f0dc, dust: 0x9a9078, mote: 0xf4ecb4 },
  port: { bg: 'port', tile: 'concrete', rock: '#858b92', deep: '#273040', crust: '#c4bba9', cover: 'none', water: 0x4a7890, waterDeep: 0x18364c, foam: 0xeef4f4, dust: 0xb4aca0, mote: 0xfff0d8 },
};

// Особые места: финал тура и ночные точки подполья.
const SPECIAL: Record<string, Theme> = {
  stadium: { bg: 'stadium', tile: 'rock', rock: '#8c6a55', deep: '#2e2230', crust: '#d3a57c', cover: 'none', water: 0x4c6f96, waterDeep: 0x1c2c4e, foam: 0xf6ead8, dust: 0xcfa684, mote: 0xffdcae },
  'night-port': { bg: 'night-port', tile: 'concrete', rock: '#5d6a80', deep: '#121a2b', crust: '#93a0b2', cover: 'none', water: 0x2c4c70, waterDeep: 0x0f1d36, foam: 0xc4d6e6, dust: 0x8894a8, mote: 0xffd9a0 },
  'night-docks': { bg: 'night-docks', tile: 'concrete', rock: '#66646e', deep: '#141828', crust: '#a39a96', cover: 'none', water: 0x2a4a66, waterDeep: 0x0e1c32, foam: 0xbfd2de, dust: 0x8c8c98, mote: 0xffc890 },
  'night-site': { bg: 'night-site', tile: 'concrete', rock: '#6c6c7c', deep: '#191a2b', crust: '#aaa39e', cover: 'none', water: 0x37496e, waterDeep: 0x151c38, foam: 0xccd2e4, dust: 0x9c98a2, mote: 0xffd090 },
};
const NIGHT: Record<string, string> = { 'Мост': 'night-port', 'Плот': 'night-docks', 'Барабан': 'night-site' };

const PLACE: Record<string, keyof typeof THEMES> = {
  'Две площадки': 'mountains', 'Остров-чаша': 'sunset', 'Два острова': 'mountains', 'Мост': 'port', 'Большие качели': 'desert', 'Барабан': 'port',
  'Волны': 'sunset', 'Ступень': 'forest', 'Плот': 'port', 'Плато': 'desert', 'Перевал': 'mountains', 'Ярусы': 'port', 'Капсула': 'forest', 'Арка': 'desert',
  'Расщелина': 'mountains', 'Карусель': 'sunset', 'Барханы': 'desert', 'Чаши': 'sunset', 'Двое качелей': 'forest', 'Водопой': 'forest', 'Восьмёрка': 'sunset',
};

export function themeOf(arena: string, night = false): Theme {
  if (arena === 'Стадион') return SPECIAL.stadium;
  if (night && NIGHT[arena]) return SPECIAL[NIGHT[arena]];
  const all = Object.values(THEMES);
  return THEMES[PLACE[arena]] ?? all[[...arena].reduce((h, c) => h + c.charCodeAt(0), 0) % all.length];
}

const images = new Map<string, HTMLImageElement>();
let ready: Promise<void> | null = null;
export function loadArenaImages(): Promise<void> {
  ready ??= Promise.all([...Object.keys(THEMES), ...Object.keys(SPECIAL), 'rock', 'concrete'].map(async (n) => {
    const im = new Image();
    im.src = `./gfx/bg/${n}.webp`;
    await im.decode();
    images.set(n, im);
  })).then(() => undefined).catch((e) => { ready = null; throw e; });
  return ready;
}
export const arenaImage = (name: string) => images.get(name)!;
