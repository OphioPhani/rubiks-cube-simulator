export type InnerBodyColor = 'black' | 'white';

export const DEFAULT_INNER_BODY_COLOR: InnerBodyColor = 'black';

export interface InnerBodyPalette {
  rubikPlastic: string;
  rubikEdgeStroke: string;
  mirrorBody: string;
  mirrorEdgeStroke: string;
  pyraminxBody: string;
  pyraminxEdgeStroke: string;
  gearHousing: string;
  gearHousingRimStroke: string;
  gearCoreSphere: string;
  gearCoreShadow: string;
  gearCoreFill: string;
  gearEdgeCoreFill: string;
  gearEdgeCoreStroke: string;
  gearCharcoal: string;
  gearCharcoalStroke: string;
  gearGunmetal: string;
  gearGunmetalPin: string;
  gearPinionFill: string;
  gearOutline: string;
}

const INNER_BODY_PALETTES: Record<InnerBodyColor, InnerBodyPalette> = {
  black: {
    rubikPlastic: '#1a1a1a',
    rubikEdgeStroke: '#0a0f0c',
    mirrorBody: '#111214',
    mirrorEdgeStroke: '#050607',
    pyraminxBody: '#111317',
    pyraminxEdgeStroke: '#0a0f0c',
    gearHousing: '#13161b',
    gearHousingRimStroke: '#222731',
    gearCoreSphere: '#10141b',
    gearCoreShadow: '#0d1016',
    gearCoreFill: '#13171f',
    gearEdgeCoreFill: '#171c25',
    gearEdgeCoreStroke: '#232b38',
    gearCharcoal: '#1a202a',
    gearCharcoalStroke: '#303a4a',
    gearGunmetal: '#27303e',
    gearGunmetalPin: '#2d3748',
    gearPinionFill: '#2a3342',
    gearOutline: '#0a0d12',
  },
  white: {
    rubikPlastic: '#edf0f5',
    rubikEdgeStroke: '#9aa3b2',
    mirrorBody: '#eef1f6',
    mirrorEdgeStroke: '#9ea7b8',
    pyraminxBody: '#edf0f5',
    pyraminxEdgeStroke: '#9aa3b2',
    gearHousing: '#f2f5fa',
    gearHousingRimStroke: '#adb7c8',
    gearCoreSphere: '#d5dce7',
    gearCoreShadow: '#c4ccd9',
    gearCoreFill: '#dce2ec',
    gearEdgeCoreFill: '#d4dbe6',
    gearEdgeCoreStroke: '#94a0b4',
    gearCharcoal: '#d8dfe9',
    gearCharcoalStroke: '#8d98ac',
    gearGunmetal: '#c4cddb',
    gearGunmetalPin: '#9ea9bc',
    gearPinionFill: '#bcc6d6',
    gearOutline: '#7b8699',
  },
};

export function getInnerBodyPalette(color: InnerBodyColor): InnerBodyPalette {
  return INNER_BODY_PALETTES[color];
}

export type InnerBodyListener = (
  color: InnerBodyColor,
  palette: InnerBodyPalette
) => void;

let currentInnerBodyColor: InnerBodyColor = DEFAULT_INNER_BODY_COLOR;
const listeners = new Set<InnerBodyListener>();

export function getInnerBodyColor(): InnerBodyColor {
  return currentInnerBodyColor;
}

export function setInnerBodyColor(color: InnerBodyColor): void {
  if (currentInnerBodyColor === color) {
    return;
  }
  currentInnerBodyColor = color;
  const palette = getInnerBodyPalette(color);
  for (const listener of listeners) {
    listener(color, palette);
  }
}

export function subscribeInnerBodyColor(listener: InnerBodyListener): () => void {
  listeners.add(listener);
  listener(currentInnerBodyColor, getInnerBodyPalette(currentInnerBodyColor));
  return () => {
    listeners.delete(listener);
  };
}
