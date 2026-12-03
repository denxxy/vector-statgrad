export const normalizeAnswer = (value) => value.normalize('NFKC').trim().toLowerCase()
  .replace(/(?<=\d),(?=\d)/g, '.').replaceAll('−', '-');
