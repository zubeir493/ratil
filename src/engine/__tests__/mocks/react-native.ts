export const Platform = {
  OS: 'android' as const,
  select<T>(obj: { android?: T; ios?: T; default?: T }): T | undefined {
    return obj.android ?? obj.default;
  },
};
