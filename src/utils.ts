/** Safe error message extraction for catch blocks. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}