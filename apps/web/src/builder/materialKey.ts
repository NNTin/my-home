export interface DrawMaterial {
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  metalness?: number;
  roughness?: number;
  doubleSided?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
  backlit?: boolean;
  shadowProxy?: boolean;
}

export const materialKey = (m: DrawMaterial | undefined): string =>
  [
    m?.transparent ? 't' : 'o',
    m?.depthWrite === false ? 'n' : 'w',
    m?.doubleSided ? '2' : '1',
    m?.metalness ?? '',
    m?.roughness ?? '',
    m?.emissive ? `${m.emissive}*${m.emissiveIntensity ?? 1}` : '',
    ...(m?.backlit ? ['b'] : []),
    ...(m?.shadowProxy ? ['s'] : []),
  ].join('/');
