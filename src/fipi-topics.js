import { readFileSync } from 'node:fs';
import { fipiMathLevels, fipiTaskFromUrl, fipiTaskUrl } from './fipi-math.js';

const { groups } = JSON.parse(readFileSync(new URL('../output/fipi-topic-index.json', import.meta.url), 'utf8'));
const topicKey = (subject, topic) => JSON.stringify([subject, topic]);
const byTopic = Map.groupBy(groups, ({ subject, topic }) => topicKey(subject, topic));
const mathTopics = new Map(Object.entries(fipiMathLevels).map(([level, { project }]) => {
  const byCode = new Map();
  for (const { ids, topic } of groups.filter((group) => group.project === project)) {
    for (const id of ids) {
      if (!byCode.has(id)) byCode.set(id, new Set());
      byCode.get(id).add(topic);
    }
  }
  return [level, byCode];
}));

export const fipiTopics = [...byTopic.values()].map(([{ subject, topic, guideUrl }]) => ({ subject, topic, guideUrl }));
export const fipiMathTopicCodes = (level) => [...mathTopics.get(level).keys()];
export const fipiMathTopicNames = (level, code) => [...(mathTopics.get(level).get(code) ?? [])];

export function fipiTopicReferences(subject, topic, sourceUrls) {
  const published = new Set(sourceUrls.map(fipiTaskFromUrl)
    .filter(Boolean).map(({ project, id }) => fipiTaskUrl(project, id)));
  const references = new Map();
  for (const { project, guideUrl, ids } of byTopic.get(topicKey(subject, topic)) ?? []) {
    const level = Object.keys(fipiMathLevels).find((key) => fipiMathLevels[key].project === project);
    const group = references.get(project) ?? { level, guides: new Set(), tasks: new Map() };
    group.guides.add(guideUrl);
    for (const id of ids) {
      const sourceUrl = fipiTaskUrl(project, id);
      if (!published.has(sourceUrl)) group.tasks.set(id, { id, sourceUrl });
    }
    references.set(project, group);
  }
  return [...references.values()].map(({ level, guides, tasks }) => ({
    level, guideUrls: [...guides], tasks: [...tasks.values()].sort((a, b) => a.id.localeCompare(b.id))
  }));
}
