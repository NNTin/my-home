export const PAGE =
  '<!doctype html><html><body style="margin:0"><div id="view"></div></body></html>';

export const hostScript = (host) => `${host}\nwindow.myHomeMount = mountHost;`;

export const mounted = () => typeof window.myHomeMount === 'function';

export function mount({ html, scene, height }) {
  window.myHome = window.myHomeMount(document.getElementById('view'), {
    html,
    input: {},
    context: {
      theme: 'light',
      displayMode: 'inline',
      availableDisplayModes: ['inline'],
      platform: 'web',
      containerDimensions: { height },
    },
    callTool: async ({ name }) => {
      if (name !== 'get_viewer_scene') throw new Error('The render service holds the scene only');
      return { structuredContent: scene };
    },
  });
}

export const capture = (shot) => window.myHome.host.capture(shot);
