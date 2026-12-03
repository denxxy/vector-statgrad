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

export function resultMatches(rows, roster) {
  const identities = roster.map((user) => {
    const parts = nameParts(user.name);
    const exact = [...parts].sort().join(' ');
    return { user, exact, parts, short: parts.length === 3 ? firstAndLast(parts) : exact };
  });
  const targets = rows.map(({ name, nameKey }) => {
    const exact = nameKey ?? comparableName(name);
    const legacy = exact.split(' ');
    const parts = name ? nameParts(name) : legacy.length === 2 ? legacy : [];
    let matches = identities.filter((entry) => entry.exact === exact);
    if (parts.length === 2) {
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
