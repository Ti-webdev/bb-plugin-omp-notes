import type { Note } from './contract';

export function groupByAdvisor(notes: Note[]) {
  const groups = new Map<string, Note[]>();
  for (const note of notes) {
    const group = groups.get(note.advisor);
    if (group) group.push(note);
    else groups.set(note.advisor, [note]);
  }
  return [...groups.values()];
}
