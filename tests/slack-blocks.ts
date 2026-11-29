export function savedRowsBlock(blocks: any[]): any {
  return blocks.find(block => block.type === 'rich_text' && block.block_id === 'saved_rows');
}

export function listedRows(blocks: any[]): Array<{ fields: Record<string, string>; actions: any[] }> {
  const list = savedRowsBlock(blocks);
  if (!list) return [];
  const actions = new Map<number, any[]>();
  let number: number | undefined;
  for (const block of blocks.slice(blocks.indexOf(list) + 1)) {
    if (block.type === 'context') number = Number(/^Ligne (\d+)\b/.exec(block.elements[0]?.text)?.[1]);
    else if (block.type === 'actions' && number) actions.set(number, [...(actions.get(number) ?? []), ...block.elements]);
    else break;
  }
  return list.elements.map((row: any, index: number) => {
    const fields: Record<string, string> = {};
    let heading: string | undefined;
    for (const part of row.elements) {
      if (part.style?.bold && part.text.endsWith(' : ')) {
        const label = part.text.slice(0, -3) as string;
        heading = label;
        fields[label] = '';
      } else if (part.text === '\n') heading = undefined;
      else if (heading !== undefined) fields[heading] += part.text;
    }
    return { fields, actions: actions.get(index + 1) ?? [] };
  });
}
