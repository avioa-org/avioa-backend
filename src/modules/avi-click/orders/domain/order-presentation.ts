export type OrderPart = { text: string; style: 'bold' | 'italic' | 'normal' };
export type OrderPresentation = {
  lines: { level: number; parts: OrderPart[] }[];
  plainText: string;
  html: string;
};

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ] ?? char,
  );

function inlineParts(text: string): OrderPart[] {
  return text
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith('*') && part.endsWith('**')
        ? { text: part.slice(2, -2), style: 'bold' }
        : part.startsWith('*') && part.endsWith('*')
          ? { text: part.slice(1, -1), style: 'italic' }
          : { text: part, style: 'normal' },
    );
}

export function presentOrder(
  template: string,
  fieldValues: Record<string, string>,
  sections: Record<string, string[]> = {},
): OrderPresentation {
  const lines: OrderPresentation['lines'] = [];

  for (const sourceLine of template.split('\n')) {
    const field = sourceLine.match(/^(.*?\*\*([^*]+):\*\*)(?:[^]*?)(\\?)$/);
    const heading = sourceLine.match(/^(#{1,3}) (.*)$/);

    let parts: OrderPart[];

    if (field && Object.hasOwn(fieldValues, field[2])) {
      parts = inlineParts(field[1]);
      const value = fieldValues[field[2]];
      if (value) parts.push({ text: ' ' + value, style: 'normal' });
    } else {
      parts = inlineParts(
        (heading ? heading[2] : sourceLine).replace(/\\$/, ''),
      );
    }
    lines.push({ level: heading ? heading[1].length : 0, parts });

    for (const value of sections[sourceLine] || []) {
      lines.push({ level: 0, parts: [{ text: value, style: 'normal' }] });
    }
  }

  const plainText = lines
    .map((line) => line.parts.map((part) => part.text).join(''))
    .join('\n');

  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.65;white-space:pre-wrap">' +
    lines
      .map((line) => {
        const content = line.parts
          .map((part) => {
            const text = escapeHtml(part.text).replace(/\n/g, '<br>');
            return part.style === 'bold'
              ? '<strong>' + text + '</strong>'
              : part.style === 'italic'
                ? '<em>' + text + '</em>'
                : text;
          })
          .join('');
        return (
          '<div' +
          (line.level ? ' style="font-weight:bold"' : '') +
          '>' +
          (content || '<br>') +
          '</div>'
        );
      })
      .join('') +
    '</div>';

  return { lines, plainText, html };
}
