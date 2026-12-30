export const TRAIN_MEDIA = {
  hero: '/src/assets/images/hero_indian_express_1798624186330.jpg',
  rajdhani: '/src/assets/images/train_rajdhani_corridor_1798624188291.jpg',
  vande_bharat: '/src/assets/images/train_vande_bharat_1798624189220.jpg',
  konkan: '/src/assets/images/train_coastal_konkan_1798624189617.jpg',
} as const;

export type TrainMediaKey = keyof typeof TRAIN_MEDIA;
