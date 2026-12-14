function nameParts(name) {
  return name.normalize('NFC').trim().toLocaleLowerCase('ru').split(/\s+/u);
}

export function comparableName(name) {
  return nameParts(name).sort().join(' ');
}

function firstAndLast(parts) {
  // Support both «Фамилия Имя Отчество» and «Имя Отчество Фамилия».
  const patronymic = /(?:вич|вна|ична)$/u;
  const last = patronymic.test(parts[1]) && !patronymic.test(parts[2]) ? parts[2] : parts[1];
  return [parts[0], last].sort().join(' ');
}

const initialToken = /^\p{L}\.?$/u;
const nameWord = /^\p{L}+(?:[-‐‑]\p{L}+)*$/u;
const foldYo = (word) => word.replaceAll('ё', 'е');

function resultParts(name) {
  return nameParts(name.replace(/,\s*/gu, ' ').replace(/[‐‑]/gu, '-')).map(foldYo);
}

function abbreviatedName(parts) {
  if (parts.length !== 2) return null;
  const index = parts.findIndex((part) => initialToken.test(part));
  if (index === -1 || !nameWord.test(parts[1 - index])) return null;
  return { surname: foldYo(parts[1 - index]), initial: foldYo(parts[index].replace('.', '')) };
}

function matchesAbbreviation(short, { surname, initial }) {
  const words = short.split(' ');
  if (words.length !== 2 || !words.every((word) => nameWord.test(word))) return false;
  const [a, b] = words.map(foldYo);
  return (a === surname && b.startsWith(initial)) || (b === surname && a.startsWith(initial));
}

export function resultMatches(rows, roster) {
  const identities = roster.map((user) => {
    const parts = resultParts(user.name);
    const exact = [...parts].sort().join(' ');
    return { user, exact, parts, short: parts.length === 3 ? firstAndLast(parts) : exact };
  });
  const targets = rows.map(({ name, nameKey }) => {
    const normalized = resultParts(name || nameKey);
    const exact = [...normalized].sort().join(' ');
    const parts = name || normalized.length === 2 ? normalized : [];
    const abbreviated = abbreviatedName(parts);
    let matches = identities.filter((entry) => entry.exact === exact);
    if (abbreviated) {
      matches = identities.filter((entry) => entry.exact === exact || matchesAbbreviation(entry.short, abbreviated));
    } else if (parts.length === 2) {
      matches = identities.filter((entry) => entry.exact === exact ||
        (entry.parts.length === 3 && entry.short === exact));
    } else if (parts.length === 3 && !matches.length) {
      const short = firstAndLast(parts);
      matches = identities.filter((entry) => entry.short === short);
      if (matches[0]?.parts.length !== 2) return null;
    }
    return matches.length === 1 && matches[0].user.active ? matches[0].user : null;
  });
  const counts = new Map();
  for (const user of targets) if (user) counts.set(user.id, (counts.get(user.id) ?? 0) + 1);
  return targets.map((user) => user && counts.get(user.id) === 1 ? user : null);
}
