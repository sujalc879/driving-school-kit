export const releaseVersion = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

export function meetsMinimumVersion(client: string, minimum: string): boolean {
  if (!releaseVersion.test(client) || !releaseVersion.test(minimum)) return false;
  const parts = minimum.split(".").map(Number);
  for (const [index, value] of client.split(".").entries()) {
    const difference = Number(value) - Number(parts[index]);
    if (difference !== 0) return difference > 0;
  }
  return true;
}
