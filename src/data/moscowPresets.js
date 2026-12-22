export const MOSCOW_PRESETS = [
  {
    id: 'kremlin',
    lat: 55.7539,
    lon: 37.6208,
    image: '/presets/kremlin.jpg',
    name: {
      ru: 'Кремль / Красная площадь',
      en: 'Kremlin / Red Square',
    },
    shortName: {
      ru: 'Кремль',
      en: 'Kremlin',
    },
    description: {
      ru: 'Спасская башня и сердце исторической Москвы',
      en: 'Spasskaya Tower and the historic heart of Moscow',
    },
  },
  {
    id: 'st-basil',
    lat: 55.7525,
    lon: 37.6231,
    image: '/presets/st-basil.jpg',
    name: {
      ru: 'Храм Василия Блаженного',
      en: "St. Basil's Cathedral",
    },
    shortName: {
      ru: 'Василий Блаж.',
      en: "St. Basil's",
    },
    description: {
      ru: 'Собор Покрова Пресвятой Богородицы на Рву (XVI век)',
      en: 'Cathedral of Vasily the Blessed (16th century)',
    },
  },
  {
    id: 'vdnh',
    lat: 55.8263,
    lon: 37.6377,
    image: '/presets/vdnh.jpg',
    name: {
      ru: 'ВДНХ',
      en: 'VDNKh',
    },
    shortName: {
      ru: 'ВДНХ',
      en: 'VDNKh',
    },
    description: {
      ru: 'Арка Главного входа и знаменитые фонтаны',
      en: 'Main Entrance Arch and iconic Soviet architecture',
    },
  },
  {
    id: 'arbat',
    lat: 55.7495,
    lon: 37.5907,
    image: '/presets/arbat.jpg',
    name: {
      ru: 'Старый Арбат',
      en: 'Old Arbat Street',
    },
    shortName: {
      ru: 'Арбат',
      en: 'Arbat',
    },
    description: {
      ru: 'Знаменитая пешеходная улица с особняками и стеной Цоя',
      en: 'Historic pedestrian street lined with mansions',
    },
  },
  {
    id: 'bolshoi',
    lat: 55.7601,
    lon: 37.6186,
    image: '/presets/bolshoi.jpg',
    name: {
      ru: 'Большой театр',
      en: 'Bolshoi Theatre',
    },
    shortName: {
      ru: 'Большой',
      en: 'Bolshoi',
    },
    description: {
      ru: 'Легендарный театр оперы и балета с квадригой Аполлона',
      en: 'Legendary opera and ballet theatre with Apollo quadriga',
    },
  },
];

export function getPresetById(id) {
  return MOSCOW_PRESETS.find((p) => p.id === id) || null;
}
