import libraryLogo from './loaders/library-logo.js';

const DEFAULT_LOADER = 'library-logo';

/**
 * @const loaders
 * @description The full-site loaders, by name, as HTML. A full-site loader fills the window while the app's JavaScript loads,
 * so visitors don't see a blank or half-styled page. Use one with spaMiddleware's loader option, or with getLoader.
 *
 * - 'library-logo' (the default): the UC Davis Library logo, centered on white, gently pulsing UC Davis blue, with gold ripples.
 *
 * Each loader's root element has the id cork-site-loader, and its classes start with cork-site-loader__, so the app hides it
 * the same way whichever is used: see the example. Each loader's styles are inline, and use the theme's color variables
 * (e.g. --ucd-blue) if the page has them, or the UC Davis colors if not.
 * @property {String} library-logo - The UC Davis Library logo, with ripples.
 * @example <caption>Hiding the loader once the app has rendered</caption>
 * // in the app's main element, e.g. <book-app style="display: none;">
 * firstUpdated() {
 *   this.AppStateModel.init(['book', 'author']);
 *   document.querySelector('#cork-site-loader')?.remove();
 *   this.style.display = '';
 * }
 *
 * @example <caption>Listing them</caption>
 * import { loaders } from '@ucd-lib/spa-router-middleware';
 *
 * Object.keys(loaders); // ['library-logo']
 */
const loaders = Object.freeze({
  'library-logo': libraryLogo
});

/**
 * @function getLoader
 * @description Gets a full-site loader's HTML, by name, e.g. to put in a page that spaMiddleware doesn't serve. With
 * spaMiddleware, use its loader option instead, which fills {{loader}}.
 * @param {String} name - The loader's name (see loaders). Default: 'library-logo'.
 * @returns {String} The loader's HTML, with its styles.
 * @throws {Error} If there's no loader with that name.
 * @example <caption>In your own template</caption>
 * import { getLoader } from '@ucd-lib/spa-router-middleware';
 *
 * const html = `
 *   <body>
 *     ${getLoader('library-logo')}
 *     <book-app style="display: none;"></book-app>
 *   </body>`;
 *
 * @example <caption>Under another placeholder, with spaMiddleware's template</caption>
 * // fills {{siteLoader}}, e.g. in an HTML file written before the loader option
 * app.use(spaMiddleware({
 *   htmlFile,
 *   appRoutes,
 *   template: () => ({ siteLoader: getLoader() })
 * }));
 */
function getLoader(name=DEFAULT_LOADER) {
  if( !Object.hasOwn(loaders, name) ) {
    throw new Error(`Unknown loader: ${name}. Loaders: ${Object.keys(loaders).join(', ')}`);
  }
  return loaders[name];
}

export { loaders, getLoader };
