// Version 1 is the schema every database starts from; migrations are numbered from 2.
export const baselineVersion = 1;

export type Migration = { version: number; name: string; sql: string };

// File names look like 0002-add-tags.sql; anything else in the folder is ignored.
export function parseMigrations(files: Record<string, string>): Migration[] {
  const found = Object.entries(files)
    .map(([file, sql]) => {
      const match = /(?:^|\/)(\d{4})-([\w-]+)\.sql$/.exec(file);
      return match
        ? { version: Number(match[1]), name: match[2] ?? "", sql }
        : null;
    })
    .filter((migration): migration is Migration => migration !== null)
    .sort((a, b) => a.version - b.version);
  found.forEach((migration, index) => {
    if (migration.version !== baselineVersion + 1 + index)
      throw new Error(
        `Migration ${migration.name} is numbered ${migration.version}; expected ${baselineVersion + 1 + index}.`,
      );
  });
  return found;
}

export function latestVersion(migrations: readonly Migration[]) {
  return migrations.at(-1)?.version ?? baselineVersion;
}

export function pendingMigrations(
  migrations: readonly Migration[],
  current: number,
) {
  return migrations.filter((migration) => migration.version > current);
}
