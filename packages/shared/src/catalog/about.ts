export interface TypeAbout {
  labels?: Readonly<Record<string, string>>;
  options?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  allowance?: string;
  shares?: Readonly<Record<string, string>>;
}
