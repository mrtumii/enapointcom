/** Enough of a name to recognise your own meter, not enough to learn a stranger's: "Ad••• Ok•••". */
export const maskName = (name: string) =>
  name.split(/\s+/).filter((w) => /\p{L}/u.test(w)).slice(0, 4).map((w) => Array.from(w).slice(0, 2).join("") + "•••").join(" ");
