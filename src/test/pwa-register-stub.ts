// Tests run without the offline plugin, so its virtual module is replaced by this no-op.
export function registerSW() {
  return async () => {};
}
