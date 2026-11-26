export function prototypeSafeFormFields(
  form: FormData,
  excludedField: string,
): Record<string, unknown> {
  return Object.fromEntries([...form.entries()].filter(([name]) => name !== excludedField));
}
