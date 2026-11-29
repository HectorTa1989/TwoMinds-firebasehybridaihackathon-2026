export interface BrowserInfo {
  name: string;
  major: number | null;
  desktop: boolean;
  /** Chrome 139 or newer on desktop: the combination the on-device path needs. */
  meetsChromeRequirement: boolean;
}

/** Reads a user-agent string. Only needs to be right about Chrome and Chromium-based browsers. */
export function detectBrowser(ua: string): BrowserInfo {
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const edge = /Edg\/(\d+)/.exec(ua);
  const opera = /OPR\/(\d+)/.exec(ua);
  const chrome = /(?:Chrome|CriOS)\/(\d+)/.exec(ua);
  const firefox = /Firefox\/(\d+)/.exec(ua);
  const safari = /Version\/(\d+).*Safari/.exec(ua);
  let name = 'an unknown browser';
  let major: number | null = null;
  if (edge) [name, major] = ['Edge', Number(edge[1])];
  else if (opera) [name, major] = ['Opera', Number(opera[1])];
  else if (firefox) [name, major] = ['Firefox', Number(firefox[1])];
  else if (chrome) [name, major] = ['Chrome', Number(chrome[1])];
  else if (safari) [name, major] = ['Safari', Number(safari[1])];
  const isChrome = name === 'Chrome';
  return { name, major, desktop: !mobile, meetsChromeRequirement: isChrome && !mobile && (major ?? 0) >= 139 };
}
