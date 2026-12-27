import type { TypeAbout } from '../about';

export const infrastructureAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.server-rack': {
    labels: {
      serverHeight: 'Units per server',
      ledColor: 'Status light colour',
    },
  },
  'furniture.network-cabinet': {
    labels: {
      ledColor: 'Status light colour',
    },
  },
  'furniture.router-shelf': {
    labels: {
      levels: 'Shelf boards',
      ledColor: 'Status light colour',
    },
  },
  'furniture.screen-wall': {
    labels: {
      color: 'Frame colour',
    },
  },
  'furniture.storage-array': {
    labels: {
      enclosureHeight: 'Units per enclosure',
      ledColor: 'Status light colour',
    },
  },
  'furniture.backup-shelf': {
    labels: {
      levels: 'Shelf boards',
      boxes: 'Boxes per board',
      ledColor: 'Status light colour',
    },
  },
  'furniture.automation-board': {
    labels: {
      color: 'Board colour',
      lineColor: 'Connector colour',
    },
  },
  'furniture.cable-tray': {
    labels: {
      width: 'Length',
      depth: 'Width',
      height: 'Rail height',
    },
  },
  'furniture.ups': {
    labels: {
      modules: 'Battery modules',
      ledColor: 'Status light colour',
    },
  },
};
