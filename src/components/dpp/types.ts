export type PlayerQ = {
  p: string;
  n: number;
  t: "m" | "n";
  src: string;
  k: string;
  a: number[];
  note: string;
  cn: string;
  kp: string;
  own: string;
};

export type StoredDpp = {
  id: string;
  title: string;
  sub: string;
  createdAt: number;
  S: Record<string, string>;
  PRIM: Record<string, string>;
  Q: PlayerQ[];
  IMG: Record<string, string>;
};

export type DppMeta = { id: string; title: string; sub: string; count: number; createdAt: number };

/** Image map keys: q = question (with options and figure), s = sir's solution, f = separate figure. */
export const imgKey = (kind: "q" | "s" | "f", p: string, n: number) => `${kind}${p}_${n}`;
