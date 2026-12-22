export const MOSCOW_PRESETS = [
  {
    id: 'christ-saviour',
    lat: 55.7446,
    lon: 37.6055,
    image: '/presets/christ-saviour.jpg',
    name: {
      ru: 'Храм Христа Спасителя',
      en: 'Cathedral of Christ the Saviour',
    },
    shortName: {
      ru: 'ХХС',
      en: 'Christ Saviour',
    },
    description: {
      ru: 'Главный кафедральный собор на Волхонке с панорамной смотровой площадкой',
      en: 'Iconic golden-domed cathedral overlooking the Moskva River',
    },
  },
  {
    id: 'patriarch-bridge',
    lat: 55.7432,
    lon: 37.6083,
    image: '/presets/patriarch-bridge.jpg',
    name: {
      ru: 'Патриарший мост',
      en: 'Patriarshy Bridge',
    },
    shortName: {
      ru: 'Патриарший мост',
      en: 'Patriarshy Bridge',
    },
    description: {
      ru: 'Пешеходный мост от ХХС к Берсеневской набережной с лучшим видом на Кремль',
      en: 'Pedestrian bridge linking the cathedral to the Kremlin panorama',
    },
  },
  {
    id: 'red-october',
    lat: 55.7408,
    lon: 37.6095,
    image: '/presets/red-october.jpg',
    name: {
      ru: 'Красный Октябрь',
      en: 'Red October',
    },
    shortName: {
      ru: 'Кр. Октябрь',
      en: 'Red October',
    },
    description: {
      ru: 'Краснокирпичная шоколадная фабрика Эйнема и арт-кластер на Стрелке',
      en: 'Historic red-brick chocolate factory turned creative cluster',
    },
  },
  {
    id: 'peter-great',
    lat: 55.7386,
    lon: 37.6082,
    image: '/presets/peter-great.jpg',
    name: {
      ru: 'Памятник Петру I',
      en: 'Peter the Great Statue',
    },
    shortName: {
      ru: 'Пётр I',
      en: 'Peter I',
    },
    description: {
      ru: '98-метровый монумент Зураба Церетели на искусственном острове у Стрелки',
      en: '98-meter monument by Zurab Tsereteli at the river fork',
    },
  },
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
