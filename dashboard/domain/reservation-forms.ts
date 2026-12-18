// 제목이 없는 폼은 반복되는 이름 항목을 기준으로 나눈다. 빈 줄은 한 사람의 폼 안에도 올 수 있다.
export function splitReservationForms(text: string): string[] {
  const sections = text.split(/^[ \t]*-{3,}[ \t]*\r?$/m);
  const parts = sections.flatMap(section => {
    const lines = section.split(/\r?\n/);
    const headers: number[] = [];
    const names: number[] = [];
    lines.forEach((line, i) => {
      if (/^\s*(?:\d+[.)]\s*)?\[\s*(?:appointment|reservation)\s+(?:request|form)\s*\]/i.test(line)) headers.push(i);
      if (/^[\s*•\-–\d.)]*(?:(?:full |passport |english )?name|영문 이름|성함|이름|성명)\s*(?:\([^)]*\))?\s*[:：]/i.test(line)) names.push(i);
    });
    const cuts = headers.length >= 2 ? headers : names;
    return [0, ...cuts.slice(1)].map((start, i) => lines.slice(start, cuts[i + 1]).join('\n').trim());
  }).filter(Boolean);
  return parts.length > 1 ? parts : [text];
}
