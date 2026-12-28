/** The days a paper was asked for, as its file's name says them; all of them: the day it is made. */
const daysOf = (
  { from, to }: Readonly<Record<string, unknown>>,
  today: string
): string =>
  [from, to]
    .filter((day): day is string => typeof day === "string")
    .join("-") || today;

export { daysOf };
