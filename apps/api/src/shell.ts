// Safe POSIX shell quoting.
export function shellQuote(s: string): string {
  return `'` + s.replace(/'/g, `'\\''`) + `'`;
}

export function isSafeServiceName(name: string): boolean {
  return /^[a-zA-Z0-9._@\-]+$/.test(name);
}

export function isSafeContainerId(id: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_.\-]*$/.test(id);
}
