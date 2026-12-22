/** An object without some of its keys. */
const omit = <T extends object, K extends keyof T>(
  value: T,
  ...keys: readonly K[]
): Omit<T, K> =>
  Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key as K))
  ) as Omit<T, K>;

export { omit };
