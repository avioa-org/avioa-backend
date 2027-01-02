import { parseQuickGrid } from './auxiliary-quick-import';

describe('parseQuickGrid', () => {
  it('imports the CATEGORIA, RESPUESTA and HTML document with section rows', () => {
    const result = parseQuickGrid([
      ['CATEGORIA', 'RESPUESTA', '', '', 'HTML'],
      ['SOLO TIQUETES', 'Incluye tiquetes', '', '', '<p>Tiquetes</p>'],
      ['NACIONALES'],
      ['', '', '', 'CARTAGENA'],
      ['HOTEL A', 'Incluye alojamiento', '', '', '<p>Hotel A</p>'],
      ['', '', '', 'SANTA MARTA'],
      ['HOTEL B', 'Incluye desayuno'],
      ['INTERNACIONALES'],
      ['ARUBA', 'Incluye vuelo'],
    ]);
    expect(result.issues).toEqual([]);
    expect(result.entries).toEqual([
      {
        title: 'SOLO TIQUETES',
        category: 'General',
        body: 'Incluye tiquetes',
        html: '<p>Tiquetes</p>',
      },
      {
        title: 'HOTEL A',
        category: 'NACIONALES / CARTAGENA',
        body: 'Incluye alojamiento',
        html: '<p>Hotel A</p>',
      },
      {
        title: 'HOTEL B',
        category: 'NACIONALES / SANTA MARTA',
        body: 'Incluye desayuno',
        html: '',
      },
      {
        title: 'ARUBA',
        category: 'INTERNACIONALES',
        body: 'Incluye vuelo',
        html: '',
      },
    ]);
  });

  it('keeps named title and category columns independent', () => {
    const result = parseQuickGrid([
      ['Categoría', 'Respuesta', 'Título', 'HTML'],
      ['Ventas', 'Texto', 'Consulta', '<p>Texto</p>'],
      ['Ventas', 'Texto', 'Consulta', '<p>Texto</p>'],
    ]);
    expect(result.entries).toEqual([
      {
        title: 'Consulta',
        category: 'Ventas',
        body: 'Texto',
        html: '<p>Texto</p>',
      },
    ]);
    expect(result.duplicates).toBe(1);
  });

  it('rejects an unknown format', () => {
    expect(() =>
      parseQuickGrid([
        ['Producto', 'Precio'],
        ['A', '10'],
      ]),
    ).toThrow('Formato no reconocido');
  });
});
